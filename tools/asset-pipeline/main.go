package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"flag"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/ulikunitz/xz/lzma"
	"golang.org/x/image/bmp"
	"google.golang.org/protobuf/encoding/protowire"
)

type CatalogEntry struct {
	Type           string `json:"type"`
	File           string `json:"file"`
	SpriteType     int    `json:"spritetype"`
	FirstSpriteID  uint32 `json:"firstspriteid"`
	LastSpriteID   uint32 `json:"lastspriteid"`
	Area           int    `json:"area"`
}

type SheetManifestEntry struct {
	File          string `json:"file"`
	SpriteType    int    `json:"spriteType"`
	FirstSpriteID uint32 `json:"firstSpriteId"`
	LastSpriteID  uint32 `json:"lastSpriteId"`
	TileWidth     int    `json:"tileWidth"`
	TileHeight    int    `json:"tileHeight"`
}

type AppearanceSummary struct {
	ID            uint32   `json:"id"`
	Name          string   `json:"name,omitempty"`
	SpriteIDs     []uint32 `json:"spriteIds"`
	WalkSpriteIDs []uint32 `json:"walkSpriteIds,omitempty"`
	PatternWidth  uint32   `json:"patternWidth,omitempty"`
	PatternHeight uint32   `json:"patternHeight,omitempty"`
	PatternDepth  uint32   `json:"patternDepth,omitempty"`
	Layers        uint32   `json:"layers,omitempty"`
	Animated      bool     `json:"animated,omitempty"`
	Blocking      bool     `json:"blocking,omitempty"`
	Ground        bool     `json:"ground,omitempty"`
	GroundSpeed   uint32   `json:"groundSpeed,omitempty"`
	Clip          bool     `json:"clip,omitempty"`
	Bottom        bool     `json:"bottom,omitempty"`
	Top           bool     `json:"top,omitempty"`
	Stackable     bool     `json:"stackable,omitempty"`
	Pickupable    bool     `json:"pickupable,omitempty"`
	ShiftX          int32    `json:"shiftX,omitempty"`
	ShiftY          int32    `json:"shiftY,omitempty"`
	Elevation       uint32   `json:"elevation,omitempty"`
	LightBrightness uint32   `json:"lightBrightness,omitempty"`
	LightColor      uint32   `json:"lightColor,omitempty"`
}

type AppearancesIndex struct {
	Objects  map[uint32]AppearanceSummary `json:"objects"`
	Outfits  map[uint32]AppearanceSummary `json:"outfits"`
	Effects  map[uint32]AppearanceSummary `json:"effects"`
	Missiles map[uint32]AppearanceSummary `json:"missiles"`
}

type AssetManifest struct {
	Version    string               `json:"version"`
	Source     string               `json:"source"`
	Sheets     []SheetManifestEntry `json:"sheets"`
	IndexFile  string               `json:"indexFile"`
}

func main() {
	tibiaAssetsDir := flag.String("tibia-assets", "", "Path to Tibia 14 packages/Tibia/assets directory")
	rccFile := flag.String("rcc", "", "Path to Tibia 14 Qt .rcc file (e.g. bin/graphics_resources.rcc)")
	outDir := flag.String("out", "../../client/public/assets/tibia14", "Output directory for web/Tauri assets")
	maxSheets := flag.Int("max-sheets", 0, "Optional limit of spritesheets to convert (0 = all)")
	indexOnly := flag.Bool("index-only", false, "Only regenerate appearances-index.json without re-converting spritesheets")
	flag.Parse()

	if *rccFile != "" {
		if err := extractRCC(*rccFile, *outDir); err != nil {
			log.Fatalf("Failed to extract RCC: %v", err)
		}
		return
	}

	if *tibiaAssetsDir == "" {
		fmt.Println("Tibia 14 Asset Pipeline (catalog-content.json + appearances.dat + sprites-*.bmp.lzma + Qt .rcc)")
		fmt.Println("Usage (sprites): go run . --tibia-assets \"C:\\Users\\...\\Tibia\\packages\\Tibia\\assets\" --out \"../../client/public/assets/tibia14\"")
		fmt.Println("Usage (UI .rcc): go run . --rcc \"C:\\Users\\...\\Tibia\\packages\\Tibia\\bin\\graphics_resources.rcc\" --out \"../../client/public/assets/tibia14-ui\"")
		os.Exit(1)
	}

	catalogPath := filepath.Join(*tibiaAssetsDir, "catalog-content.json")
	rawCatalog, err := os.ReadFile(catalogPath)
	if err != nil {
		log.Fatalf("Failed to read %s: %v", catalogPath, err)
	}

	var catalog []CatalogEntry
	if err := json.Unmarshal(rawCatalog, &catalog); err != nil {
		log.Fatalf("Failed to parse catalog-content.json: %v", err)
	}

	spritesOutDir := filepath.Join(*outDir, "sprites")
	if err := os.MkdirAll(spritesOutDir, 0o755); err != nil {
		log.Fatalf("Failed to create output dir: %v", err)
	}

	manifest := AssetManifest{
		Version:   "tibia14",
		Source:    "tibia-client",
		Sheets:    make([]SheetManifestEntry, 0),
		IndexFile: "appearances-index.json",
	}

	converted := 0
	for _, entry := range catalog {
		switch entry.Type {
		case "appearances":
			appPath := filepath.Join(*tibiaAssetsDir, entry.File)
			log.Printf("Decoding Tibia 14 appearances Protobuf: %s", entry.File)
			idx, err := decodeAppearances(appPath)
			if err != nil {
				log.Fatalf("Failed to decode appearances.dat: %v", err)
			}
			indexBytes, err := json.Marshal(idx)
			if err != nil {
				log.Fatalf("Failed to marshal appearances index: %v", err)
			}
			if err := os.WriteFile(filepath.Join(*outDir, manifest.IndexFile), indexBytes, 0o644); err != nil {
				log.Fatalf("Failed to write appearances-index.json: %v", err)
			}
			log.Printf("Indexed %d objects, %d outfits, %d effects, %d missiles",
				len(idx.Objects), len(idx.Outfits), len(idx.Effects), len(idx.Missiles))

		case "sprite":
			if *indexOnly {
				continue
			}
			if *maxSheets > 0 && converted >= *maxSheets {
				continue
			}
			srcPath := filepath.Join(*tibiaAssetsDir, entry.File)
			pngName := strings.TrimSuffix(strings.TrimSuffix(entry.File, ".lzma"), ".bmp") + ".png"
			dstPath := filepath.Join(spritesOutDir, pngName)

			if err := convertTibiaLZMAToPNG(srcPath, dstPath); err != nil {
				log.Printf("Warning: skipping %s: %v", entry.File, err)
				continue
			}

			tw, th := spriteTypeDimensions(entry.SpriteType)
			manifest.Sheets = append(manifest.Sheets, SheetManifestEntry{
				File:          "sprites/" + pngName,
				SpriteType:    entry.SpriteType,
				FirstSpriteID: entry.FirstSpriteID,
				LastSpriteID:  entry.LastSpriteID,
				TileWidth:     tw,
				TileHeight:    th,
			})
			converted++
		}
	}

	if *indexOnly {
		log.Printf("Done! Regenerated %s in %s", manifest.IndexFile, *outDir)
		return
	}

	manifestBytes, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		log.Fatalf("Failed to marshal manifest: %v", err)
	}
	if err := os.WriteFile(filepath.Join(*outDir, "manifest.json"), manifestBytes, 0o644); err != nil {
		log.Fatalf("Failed to write manifest.json: %v", err)
	}

	log.Printf("Done! Converted %d spritesheets into %s", converted, *outDir)
}

func spriteTypeDimensions(spriteType int) (int, int) {
	switch spriteType {
	case 0:
		return 32, 32
	case 1:
		return 32, 64
	case 2:
		return 64, 32
	case 3:
		return 64, 64
	default:
		return 32, 32
	}
}

// convertTibiaLZMAToPNG strips the CIP LZMA header, decompresses the BMP, turns #FF00FF transparent, and writes PNG.
func convertTibiaLZMAToPNG(srcPath, dstPath string) error {
	raw, err := os.ReadFile(srcPath)
	if err != nil {
		return err
	}

	lzmaData, err := stripCIPLZMAHeader(raw)
	if err != nil {
		return err
	}

	r, err := lzma.NewReader(bytes.NewReader(lzmaData))
	if err != nil {
		return fmt.Errorf("lzma reader: %w", err)
	}
	bmpData, err := io.ReadAll(r)
	if err != nil {
		return fmt.Errorf("lzma read: %w", err)
	}

	img, err := bmp.Decode(bytes.NewReader(bmpData))
	if err != nil {
		return fmt.Errorf("bmp decode: %w", err)
	}

	bounds := img.Bounds()
	rgba := image.NewRGBA(bounds)
	for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
		for x := bounds.Min.X; x < bounds.Max.X; x++ {
			c := color.RGBAModel.Convert(img.At(x, y)).(color.RGBA)
			if c.R == 0xFF && c.G == 0x00 && c.B == 0xFF {
				c.A = 0
			}
			rgba.SetRGBA(x, y, c)
		}
	}

	out, err := os.Create(dstPath)
	if err != nil {
		return err
	}
	defer out.Close()
	return png.Encode(out, rgba)
}

// stripCIPLZMAHeader skips Tibia 14's 0x00 padding + 0x70 0x0A + two LEB128 varints before the standard LZMA stream.
func stripCIPLZMAHeader(raw []byte) ([]byte, error) {
	i := 0
	for i < len(raw) && raw[i] == 0x00 {
		i++
	}
	// CIP prefix: 0x70 0x0A followed by 2 LEB128 varints
	if i+2 < len(raw) && raw[i] == 0x70 && raw[i+1] == 0x0A {
		i += 2
		for v := 0; v < 2; v++ {
			for i < len(raw) && (raw[i]&0x80) != 0 {
				i++
			}
			i++ // consume final byte of varint
		}
	}
	if i+13 > len(raw) {
		return nil, fmt.Errorf("invalid lzma stream length")
	}
	// Keep 5-byte LZMA properties, set 8-byte uncompressed size to unknown (0xFFFFFFFFFFFFFFFF)
	hdr := make([]byte, 0, len(raw)-i)
	hdr = append(hdr, raw[i:i+5]...)
	var unknown [8]byte
	binary.LittleEndian.PutUint64(unknown[:], ^uint64(0))
	hdr = append(hdr, unknown[:]...)
	hdr = append(hdr, raw[i+13:]...)
	return hdr, nil
}

// decodeAppearances decodes Tibia 14 appearances-*.dat wire format without needing external protoc at build time.
func decodeAppearances(path string) (*AppearancesIndex, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}

	idx := &AppearancesIndex{
		Objects:  make(map[uint32]AppearanceSummary),
		Outfits:  make(map[uint32]AppearanceSummary),
		Effects:  make(map[uint32]AppearanceSummary),
		Missiles: make(map[uint32]AppearanceSummary),
	}

	for len(data) > 0 {
		num, typ, n := protowire.ConsumeTag(data)
		if n < 0 {
			return nil, protowire.ParseError(n)
		}
		data = data[n:]
		if typ != protowire.BytesType {
			m := protowire.ConsumeFieldValue(num, typ, data)
			if m < 0 {
				return nil, protowire.ParseError(m)
			}
			data = data[m:]
			continue
		}
		msgBytes, m := protowire.ConsumeBytes(data)
		if m < 0 {
			return nil, protowire.ParseError(m)
		}
		data = data[m:]

		app := parseAppearance(msgBytes)
		switch num {
		case 1:
			idx.Objects[app.ID] = app
		case 2:
			idx.Outfits[app.ID] = app
		case 3:
			idx.Effects[app.ID] = app
		case 4:
			idx.Missiles[app.ID] = app
		}
	}

	return idx, nil
}

func parseAppearance(b []byte) AppearanceSummary {
	var out AppearanceSummary
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			break
		}
		b = b[n:]
		switch {
		case num == 1 && typ == protowire.VarintType:
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return out
			}
			out.ID = uint32(v)
			b = b[m:]
		case num == 2 && typ == protowire.BytesType:
			fgBytes, m := protowire.ConsumeBytes(b)
			if m < 0 {
				return out
			}
			parseFrameGroup(fgBytes, &out)
			b = b[m:]
		case num == 3 && typ == protowire.BytesType:
			flagBytes, m := protowire.ConsumeBytes(b)
			if m < 0 {
				return out
			}
			parseFlags(flagBytes, &out)
			b = b[m:]
		case num == 4 && typ == protowire.BytesType:
			s, m := protowire.ConsumeString(b)
			if m < 0 {
				return out
			}
			out.Name = s
			b = b[m:]
		default:
			m := protowire.ConsumeFieldValue(num, typ, b)
			if m < 0 {
				return out
			}
			b = b[m:]
		}
	}
	return out
}

func parseFrameGroup(b []byte, out *AppearanceSummary) {
	var fgType uint32
	var siBytes []byte
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			break
		}
		b = b[n:]
		switch {
		case num == 1 && typ == protowire.VarintType:
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return
			}
			fgType = uint32(v)
			b = b[m:]
		case num == 3 && typ == protowire.BytesType:
			s, m := protowire.ConsumeBytes(b)
			if m < 0 {
				return
			}
			siBytes = s
			b = b[m:]
		default:
			m := protowire.ConsumeFieldValue(num, typ, b)
			if m < 0 {
				return
			}
			b = b[m:]
		}
	}
	if len(siBytes) > 0 {
		isWalk := fgType == 1 || (len(out.SpriteIDs) > 0 && len(out.WalkSpriteIDs) == 0)
		parseSpriteInfo(siBytes, out, isWalk)
	}
}

func parseSpriteInfo(b []byte, out *AppearanceSummary, isWalk bool) {
	var sprites []uint32
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			break
		}
		b = b[n:]
		switch {
		case num == 1 && typ == protowire.VarintType:
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return
			}
			if out.PatternWidth == 0 {
				out.PatternWidth = uint32(v)
			}
			b = b[m:]
		case num == 2 && typ == protowire.VarintType:
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return
			}
			if out.PatternHeight == 0 {
				out.PatternHeight = uint32(v)
			}
			b = b[m:]
		case num == 3 && typ == protowire.VarintType:
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return
			}
			if out.PatternDepth == 0 {
				out.PatternDepth = uint32(v)
			}
			b = b[m:]
		case num == 4 && typ == protowire.VarintType:
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return
			}
			if out.Layers == 0 {
				out.Layers = uint32(v)
			}
			b = b[m:]
		case num == 5 && typ == protowire.VarintType:
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return
			}
			sprites = append(sprites, uint32(v))
			b = b[m:]
		case num == 5 && typ == protowire.BytesType:
			packed, m := protowire.ConsumeBytes(b)
			if m < 0 {
				return
			}
			for len(packed) > 0 {
				v, k := protowire.ConsumeVarint(packed)
				if k < 0 {
					break
				}
				sprites = append(sprites, uint32(v))
				packed = packed[k:]
			}
			b = b[m:]
		case num == 6 && typ == protowire.BytesType:
			_, m := protowire.ConsumeBytes(b)
			if m < 0 {
				return
			}
			out.Animated = true
			b = b[m:]
		default:
			m := protowire.ConsumeFieldValue(num, typ, b)
			if m < 0 {
				return
			}
			b = b[m:]
		}
	}
	if isWalk {
		out.WalkSpriteIDs = sprites
		if len(out.SpriteIDs) == 0 {
			out.SpriteIDs = sprites
		}
	} else if len(out.SpriteIDs) == 0 {
		out.SpriteIDs = sprites
	}
}

func parseFlags(b []byte, out *AppearanceSummary) {
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			break
		}
		b = b[n:]
		switch num {
		case 1:
			out.Ground = true
			if typ == protowire.BytesType {
				bb, m := protowire.ConsumeBytes(b)
				if m < 0 {
					return
				}
				parseBank(bb, out)
				b = b[m:]
				continue
			}
		case 2:
			out.Clip = true
		case 3:
			out.Bottom = true
		case 4:
			out.Top = true
		case 6:
			out.Stackable = true
		case 7: // light { uint32 brightness = 1; uint32 color = 2; }
			if typ == protowire.BytesType {
				lb, m := protowire.ConsumeBytes(b)
				if m < 0 {
					return
				}
				parseLight(lb, out)
				b = b[m:]
				continue
			}
		case 13:
			out.Blocking = true
		case 18:
			out.Pickupable = true
		case 26:
			if typ == protowire.BytesType {
				sb, m := protowire.ConsumeBytes(b)
				if m < 0 {
					return
				}
				parseShift(sb, out)
				b = b[m:]
				continue
			}
		case 27:
			if typ == protowire.BytesType {
				hb, m := protowire.ConsumeBytes(b)
				if m < 0 {
					return
				}
				parseHeight(hb, out)
				b = b[m:]
				continue
			}
		}
		m := protowire.ConsumeFieldValue(num, typ, b)
		if m < 0 {
			return
		}
		b = b[m:]
	}
}

func parseShift(b []byte, out *AppearanceSummary) {
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			break
		}
		b = b[n:]
		if typ == protowire.VarintType {
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return
			}
			if num == 1 {
				out.ShiftX = int32(v)
			} else if num == 2 {
				out.ShiftY = int32(v)
			}
			b = b[m:]
		} else {
			m := protowire.ConsumeFieldValue(num, typ, b)
			if m < 0 {
				return
			}
			b = b[m:]
		}
	}
}

func parseBank(b []byte, out *AppearanceSummary) {
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			break
		}
		b = b[n:]
		if num == 1 && typ == protowire.VarintType {
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return
			}
			out.GroundSpeed = uint32(v)
			b = b[m:]
		} else {
			m := protowire.ConsumeFieldValue(num, typ, b)
			if m < 0 {
				return
			}
			b = b[m:]
		}
	}
}

func parseLight(b []byte, out *AppearanceSummary) {
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			break
		}
		b = b[n:]
		if typ == protowire.VarintType {
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return
			}
			if num == 1 {
				out.LightBrightness = uint32(v)
			} else if num == 2 {
				out.LightColor = uint32(v)
			}
			b = b[m:]
		} else {
			m := protowire.ConsumeFieldValue(num, typ, b)
			if m < 0 {
				return
			}
			b = b[m:]
		}
	}
}

func parseHeight(b []byte, out *AppearanceSummary) {
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			break
		}
		b = b[n:]
		if num == 1 && typ == protowire.VarintType {
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return
			}
			out.Elevation = uint32(v)
			b = b[m:]
		} else {
			m := protowire.ConsumeFieldValue(num, typ, b)
			if m < 0 {
				return
			}
			b = b[m:]
		}
	}
}
