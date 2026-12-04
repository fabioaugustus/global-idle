package world

import (
	"encoding/binary"
	"fmt"
	"os"
)

const (
	otbmEscape    = 0xFD
	otbmNodeStart = 0xFE
	otbmNodeEnd   = 0xFF

	otbmMapData   = 2
	otbmTileArea  = 4
	otbmTile      = 5
	otbmItem      = 6
	otbmTowns     = 12
	otbmTown      = 13
	otbmHouseTile = 14

	otbmAttrTileFlags = 3
	otbmAttrActionID  = 4
	otbmAttrUniqueID  = 5
	otbmAttrText      = 6
	otbmAttrDesc      = 7
	otbmAttrTeleDest  = 8
	otbmAttrItem      = 9
	otbmAttrDepotID   = 10
	otbmAttrHouseDoor = 14
	otbmAttrCount     = 15
	otbmAttrRuneChg   = 22
	otbmAttrCharges   = 12
)

type OTBMTown struct {
	ID      uint32
	Name    string
	TempleX int
	TempleY int
	TempleZ int
}

type OTBMRegion struct {
	OriginX int
	OriginY int
	Z       int
	Width   int
	Height  int
	Towns   []OTBMTown
	// Layers[y][x] holds stacked Tibia 14 Client IDs from ground to top item.
	Layers [][][]uint32
}

type otbmNode struct {
	typ      byte
	props    []byte
	children []*otbmNode
}

func parseOTBMTree(raw []byte) (*otbmNode, error) {
	if len(raw) < 6 {
		return nil, fmt.Errorf("otbm file too short")
	}
	i := 4 // skip 4-byte magic/version header
	if raw[i] != otbmNodeStart {
		return nil, fmt.Errorf("expected NODE_START at offset 4, got 0x%02X", raw[i])
	}

	var stack []*otbmNode
	var root *otbmNode
	var curProps []byte

	for i < len(raw) {
		b := raw[i]
		switch b {
		case otbmNodeStart:
			if len(stack) > 0 {
				top := stack[len(stack)-1]
				if len(curProps) > 0 {
					top.props = append(top.props, curProps...)
					curProps = curProps[:0]
				}
			}
			i++
			if i >= len(raw) {
				return nil, fmt.Errorf("unexpected EOF after NODE_START")
			}
			node := &otbmNode{typ: raw[i]}
			if len(stack) == 0 {
				root = node
			} else {
				parent := stack[len(stack)-1]
				parent.children = append(parent.children, node)
			}
			stack = append(stack, node)
			i++

		case otbmNodeEnd:
			if len(stack) == 0 {
				return nil, fmt.Errorf("unexpected NODE_END")
			}
			top := stack[len(stack)-1]
			if len(curProps) > 0 {
				top.props = append(top.props, curProps...)
				curProps = curProps[:0]
			}
			stack = stack[:len(stack)-1]
			i++

		case otbmEscape:
			i++
			if i >= len(raw) {
				return nil, fmt.Errorf("unexpected EOF after ESCAPE")
			}
			curProps = append(curProps, raw[i])
			i++

		default:
			curProps = append(curProps, b)
			i++
		}
	}

	if root == nil {
		return nil, fmt.Errorf("empty otbm root")
	}
	return root, nil
}

type OTBMMultiFloor struct {
	OriginX   int
	OriginY   int
	DefaultZ  int
	Width     int
	Height    int
	Towns     []OTBMTown
	Floors    map[int][][][]uint32
	Teleports map[Pos]Pos
}

// LoadOTBMMultiFloor parses an OTBM file and extracts floors [minZ..maxZ] in one pass.
func LoadOTBMMultiFloor(path string, minZ, maxZ, originX, originY, width, height int) (*OTBMMultiFloor, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	root, err := parseOTBMTree(raw)
	if err != nil {
		return nil, err
	}

	var mapData *otbmNode
	for _, ch := range root.children {
		if ch.typ == otbmMapData {
			mapData = ch
			break
		}
	}
	if mapData == nil {
		return nil, fmt.Errorf("OTBM_MAP_DATA node not found")
	}

	var towns []OTBMTown
	for _, ch := range mapData.children {
		if ch.typ != otbmTowns {
			continue
		}
		for _, tn := range ch.children {
			if tn.typ != otbmTown || len(tn.props) < 11 {
				continue
			}
			p := tn.props
			id := binary.LittleEndian.Uint32(p[0:4])
			nameLen := int(binary.LittleEndian.Uint16(p[4:6]))
			if 6+nameLen+5 > len(p) {
				continue
			}
			name := string(p[6 : 6+nameLen])
			off := 6 + nameLen
			towns = append(towns, OTBMTown{
				ID:      id,
				Name:    name,
				TempleX: int(binary.LittleEndian.Uint16(p[off : off+2])),
				TempleY: int(binary.LittleEndian.Uint16(p[off+2 : off+4])),
				TempleZ: int(p[off+4]),
			})
		}
	}

	defaultZ := 7
	if originX == 0 && originY == 0 && len(towns) > 0 {
		originX = towns[0].TempleX - width/2
		originY = towns[0].TempleY - height/2
		defaultZ = towns[0].TempleZ
	}

	floors := make(map[int][][][]uint32, maxZ-minZ+1)
	teleports := make(map[Pos]Pos)
	for z := minZ; z <= maxZ; z++ {
		grid := make([][][]uint32, height)
		for y := 0; y < height; y++ {
			grid[y] = make([][]uint32, width)
		}
		floors[z] = grid
	}

	for _, area := range mapData.children {
		if area.typ != otbmTileArea || len(area.props) < 5 {
			continue
		}
		baseX := int(binary.LittleEndian.Uint16(area.props[0:2]))
		baseY := int(binary.LittleEndian.Uint16(area.props[2:4]))
		baseZ := int(area.props[4])
		if baseZ < minZ || baseZ > maxZ {
			continue
		}
		if baseX+255 < originX || baseX >= originX+width || baseY+255 < originY || baseY >= originY+height {
			continue
		}

		grid := floors[baseZ]
		for _, tn := range area.children {
			if (tn.typ != otbmTile && tn.typ != otbmHouseTile) || len(tn.props) < 2 {
				continue
			}
			lx := baseX + int(tn.props[0]) - originX
			ly := baseY + int(tn.props[1]) - originY
			if lx < 0 || ly < 0 || lx >= width || ly >= height {
				continue
			}

			off := 2
			if tn.typ == otbmHouseTile {
				off += 4
			}

			var stack []uint32
			for off < len(tn.props) {
				attr := tn.props[off]
				off++
				switch attr {
				case otbmAttrTileFlags:
					off += 4
				case otbmAttrItem:
					if off+2 <= len(tn.props) {
						groundID := uint32(binary.LittleEndian.Uint16(tn.props[off : off+2]))
						if groundID > 0 {
							stack = append(stack, groundID)
						}
					}
					off += 2
				default:
					off = len(tn.props)
				}
			}

			for _, itemNode := range tn.children {
				if itemNode.typ != otbmItem || len(itemNode.props) < 2 {
					continue
				}
				itemID := uint32(binary.LittleEndian.Uint16(itemNode.props[0:2]))
				if itemID > 0 {
					stack = append(stack, itemID)
				}
				if dest, ok := parseOTBMItemTeleport(itemNode.props[2:], originX, originY); ok {
					teleports[Pos{X: lx, Y: ly, Z: baseZ}] = dest
				}
			}

			grid[ly][lx] = stack
		}
	}

	return &OTBMMultiFloor{
		OriginX:   originX,
		OriginY:   originY,
		DefaultZ:  defaultZ,
		Width:     width,
		Height:    height,
		Towns:     towns,
		Floors:    floors,
		Teleports: teleports,
	}, nil
}

// parseOTBMItemTeleport scans OTBM item attributes for OTBM_ATTR_TELE_DEST (8).
func parseOTBMItemTeleport(props []byte, originX, originY int) (Pos, bool) {
	off := 0
	for off < len(props) {
		attr := props[off]
		off++
		switch attr {
		case 4, 5, 10, 12, 14, 16: // uint16 attrs (actionId, uniqueId, depotId, houseDoorId, etc.)
			off += 2
		case 15, 22: // uint8 attrs (count, charges)
			off++
		case 6, 7: // length-prefixed string (text, desc)
			if off+2 > len(props) {
				return Pos{}, false
			}
			slen := int(binary.LittleEndian.Uint16(props[off : off+2]))
			off += 2 + slen
		case 8: // OTBM_ATTR_TELE_DEST: uint16 x, uint16 y, uint8 z
			if off+5 > len(props) {
				return Pos{}, false
			}
			dx := int(binary.LittleEndian.Uint16(props[off : off+2]))
			dy := int(binary.LittleEndian.Uint16(props[off+2 : off+4]))
			dz := int(props[off+4])
			return Pos{X: dx - originX, Y: dy - originY, Z: dz}, true
		default:
			return Pos{}, false
		}
	}
	return Pos{}, false
}

// LoadOTBMRegion parses an OTBM file and extracts a (width x height) floor region.
// If originX == 0 && originY == 0, it automatically centers on the first town's temple.
func LoadOTBMRegion(path string, z, originX, originY, width, height int) (*OTBMRegion, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	root, err := parseOTBMTree(raw)
	if err != nil {
		return nil, err
	}

	var mapData *otbmNode
	for _, ch := range root.children {
		if ch.typ == otbmMapData {
			mapData = ch
			break
		}
	}
	if mapData == nil {
		return nil, fmt.Errorf("OTBM_MAP_DATA node not found")
	}

	var towns []OTBMTown
	for _, ch := range mapData.children {
		if ch.typ != otbmTowns {
			continue
		}
		for _, tn := range ch.children {
			if tn.typ != otbmTown || len(tn.props) < 11 {
				continue
			}
			p := tn.props
			id := binary.LittleEndian.Uint32(p[0:4])
			nameLen := int(binary.LittleEndian.Uint16(p[4:6]))
			if 6+nameLen+5 > len(p) {
				continue
			}
			name := string(p[6 : 6+nameLen])
			off := 6 + nameLen
			tx := int(binary.LittleEndian.Uint16(p[off : off+2]))
			ty := int(binary.LittleEndian.Uint16(p[off+2 : off+4]))
			tz := int(p[off+4])
			towns = append(towns, OTBMTown{
				ID:      id,
				Name:    name,
				TempleX: tx,
				TempleY: ty,
				TempleZ: tz,
			})
		}
	}

	if originX == 0 && originY == 0 && len(towns) > 0 {
		originX = towns[0].TempleX - width/2
		originY = towns[0].TempleY - height/2
		if z == 0 {
			z = towns[0].TempleZ
		}
	}

	layers := make([][][]uint32, height)
	for y := 0; y < height; y++ {
		layers[y] = make([][]uint32, width)
	}

	for _, area := range mapData.children {
		if area.typ != otbmTileArea || len(area.props) < 5 {
			continue
		}
		baseX := int(binary.LittleEndian.Uint16(area.props[0:2]))
		baseY := int(binary.LittleEndian.Uint16(area.props[2:4]))
		baseZ := int(area.props[4])
		if baseZ != z {
			continue
		}
		// Quick bounding-box reject
		if baseX+255 < originX || baseX >= originX+width || baseY+255 < originY || baseY >= originY+height {
			continue
		}

		for _, tn := range area.children {
			if (tn.typ != otbmTile && tn.typ != otbmHouseTile) || len(tn.props) < 2 {
				continue
			}
			wx := baseX + int(tn.props[0])
			wy := baseY + int(tn.props[1])
			lx := wx - originX
			ly := wy - originY
			if lx < 0 || ly < 0 || lx >= width || ly >= height {
				continue
			}

			off := 2
			if tn.typ == otbmHouseTile {
				off += 4 // skip houseId
			}

			var stack []uint32
			// Parse tile attributes (ground item is OTBM_ATTR_ITEM = 9)
			for off < len(tn.props) {
				attr := tn.props[off]
				off++
				switch attr {
				case otbmAttrTileFlags:
					off += 4
				case otbmAttrItem:
					if off+2 <= len(tn.props) {
						groundID := uint32(binary.LittleEndian.Uint16(tn.props[off : off+2]))
						if groundID > 0 {
							stack = append(stack, groundID)
						}
					}
					off += 2
				default:
					off = len(tn.props)
				}
			}

			// Parse child OTBM_ITEM nodes
			for _, itemNode := range tn.children {
				if itemNode.typ != otbmItem || len(itemNode.props) < 2 {
					continue
				}
				itemID := uint32(binary.LittleEndian.Uint16(itemNode.props[0:2]))
				if itemID > 0 {
					stack = append(stack, itemID)
				}
			}

			layers[ly][lx] = stack
		}
	}

	return &OTBMRegion{
		OriginX: originX,
		OriginY: originY,
		Z:       z,
		Width:   width,
		Height:  height,
		Towns:   towns,
		Layers:  layers,
	}, nil
}
