package main

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"unicode/utf16"

	"github.com/klauspost/compress/zstd"
)

const (
	rccFlagCompressed     = 0x01
	rccFlagDirectory      = 0x02
	rccFlagCompressedZstd = 0x04
)

func extractRCC(rccPath, outDir string) error {
	raw, err := os.ReadFile(rccPath)
	if err != nil {
		return err
	}
	if len(raw) < 20 || string(raw[0:4]) != "qres" {
		return fmt.Errorf("not a valid Qt .rcc file (missing qres magic)")
	}

	version := binary.BigEndian.Uint32(raw[4:8])
	treeOffset := binary.BigEndian.Uint32(raw[8:12])
	dataOffset := binary.BigEndian.Uint32(raw[12:16])
	namesOffset := binary.BigEndian.Uint32(raw[16:20])

	nodeSize := uint32(14)
	if version >= 2 {
		nodeSize = 22
	}

	log.Printf("Parsing Qt RCC v%d (tree=%d, data=%d, names=%d)", version, treeOffset, dataOffset, namesOffset)

	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return err
	}

	zstdDec, _ := zstd.NewReader(nil)
	defer zstdDec.Close()

	extracted := 0

	var walkNode func(index uint32, parentPath string) error
	walkNode = func(index uint32, parentPath string) error {
		off := treeOffset + index*nodeSize
		if int(off+nodeSize) > len(raw) {
			return fmt.Errorf("node %d out of bounds", index)
		}

		nameOff := binary.BigEndian.Uint32(raw[off : off+4])
		flags := binary.BigEndian.Uint16(raw[off+4 : off+6])

		name := ""
		if index > 0 {
			name = readRCCName(raw, namesOffset+nameOff)
		}
		currPath := parentPath
		if name != "" {
			currPath = filepath.Join(parentPath, name)
		}

		if (flags & rccFlagDirectory) != 0 {
			childCount := binary.BigEndian.Uint32(raw[off+6 : off+10])
			firstChild := binary.BigEndian.Uint32(raw[off+10 : off+14])
			for i := uint32(0); i < childCount; i++ {
				if err := walkNode(firstChild+i, currPath); err != nil {
					return err
				}
			}
			return nil
		}

		fileDataOff := binary.BigEndian.Uint32(raw[off+10 : off+14])
		dOff := dataOffset + fileDataOff
		if int(dOff+4) > len(raw) {
			return fmt.Errorf("data offset out of bounds for %s", currPath)
		}
		dataLen := binary.BigEndian.Uint32(raw[dOff : dOff+4])
		if int(dOff+4+dataLen) > len(raw) {
			return fmt.Errorf("data length out of bounds for %s", currPath)
		}
		payload := raw[dOff+4 : dOff+4+dataLen]

		var content []byte
		switch {
		case (flags & rccFlagCompressedZstd) != 0:
			// Qt may prepend 4-byte uncompressed size or raw zstd frame (magic 28 B5 2F FD)
			src := payload
			if len(src) > 4 && !(src[0] == 0x28 && src[1] == 0xB5 && src[2] == 0x2F && src[3] == 0xFD) {
				src = src[4:]
			}
			dec, err := zstdDec.DecodeAll(src, nil)
			if err != nil {
				return fmt.Errorf("zstd decode %s: %w", currPath, err)
			}
			content = dec

		case (flags & rccFlagCompressed) != 0:
			// Qt qCompress prepends a 4-byte big-endian uncompressed length before zlib stream
			if len(payload) < 5 {
				return fmt.Errorf("zlib payload too short for %s", currPath)
			}
			zr, err := zlib.NewReader(bytes.NewReader(payload[4:]))
			if err != nil {
				return fmt.Errorf("zlib reader %s: %w", currPath, err)
			}
			dec, err := io.ReadAll(zr)
			zr.Close()
			if err != nil {
				return fmt.Errorf("zlib read %s: %w", currPath, err)
			}
			content = dec

		default:
			content = payload
		}

		dst := filepath.Join(outDir, currPath)
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(dst, content, 0o644); err != nil {
			return err
		}
		extracted++
		return nil
	}

	if err := walkNode(0, ""); err != nil {
		return err
	}

	log.Printf("Extracted %d files from %s into %s", extracted, filepath.Base(rccPath), outDir)
	return nil
}

func readRCCName(raw []byte, off uint32) string {
	if int(off+6) > len(raw) {
		return ""
	}
	nameLen := int(binary.BigEndian.Uint16(raw[off : off+2]))
	start := int(off + 6)
	end := start + nameLen*2
	if end > len(raw) {
		return ""
	}
	u16 := make([]uint16, nameLen)
	for i := 0; i < nameLen; i++ {
		u16[i] = binary.BigEndian.Uint16(raw[start+i*2 : start+i*2+2])
	}
	return string(utf16.Decode(u16))
}
