package world

import "tibia-idle/server/internal/datapack"

type Pos struct {
	X int `json:"x"`
	Y int `json:"y"`
}

func Abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func Chebyshev(a, b Pos) int {
	dx := Abs(a.X - b.X)
	dy := Abs(a.Y - b.Y)
	if dx > dy {
		return dx
	}
	return dy
}

func Manhattan(a, b Pos) int {
	return Abs(a.X-b.X) + Abs(a.Y-b.Y)
}

// MapTemplate is shared read-only in memory across all instances of a hunt or hub.
type MapTemplate struct {
	ID       string
	Name     string
	Width    int
	Height   int
	Tiles    []byte
	Walkable []bool
	Layers   [][][]uint32
}

func NewMapTemplate(mf *datapack.MapFile, blockingIDs map[uint32]bool) *MapTemplate {
	mt := &MapTemplate{
		ID:       mf.ID,
		Name:     mf.Name,
		Width:    mf.Width,
		Height:   mf.Height,
		Tiles:    make([]byte, mf.Width*mf.Height),
		Walkable: make([]bool, mf.Width*mf.Height),
		Layers:   mf.Layers,
	}
	if len(mf.Layers) > 0 {
		for y := 0; y < mf.Height; y++ {
			for x := 0; x < mf.Width; x++ {
				idx := y*mf.Width + x
				stack := mf.Layers[y][x]
				walkable := len(stack) > 0
				for _, cid := range stack {
					if blockingIDs != nil && blockingIDs[cid] {
						walkable = false
						break
					}
				}
				mt.Tiles[idx] = '.'
				mt.Walkable[idx] = walkable
			}
		}
		return mt
	}
	for y := 0; y < mf.Height; y++ {
		row := ""
		if y < len(mf.Tiles) {
			row = mf.Tiles[y]
		}
		for x := 0; x < mf.Width; x++ {
			ch := byte('.')
			if x < len(row) {
				ch = row[x]
			}
			idx := y*mf.Width + x
			mt.Tiles[idx] = ch
			mt.Walkable[idx] = ch != '#' && ch != '~'
		}
	}
	return mt
}

func (m *MapTemplate) InBounds(p Pos) bool {
	return p.X >= 0 && p.Y >= 0 && p.X < m.Width && p.Y < m.Height
}

func (m *MapTemplate) IsWalkable(p Pos) bool {
	if !m.InBounds(p) {
		return false
	}
	return m.Walkable[p.Y*m.Width+p.X]
}

func (m *MapTemplate) TileAt(p Pos) byte {
	if !m.InBounds(p) {
		return '#'
	}
	return m.Tiles[p.Y*m.Width+p.X]
}

// ToggleDoorAt checks if any top layer on tile p is a closed/open door pair and swaps it.
// Returns (changed, newLayers, isNowOpen).
func (m *MapTemplate) ToggleDoorAt(p Pos, blockingIDs map[uint32]bool) (bool, []uint32, bool) {
	if !m.InBounds(p) || len(m.Layers) == 0 {
		return false, nil, false
	}
	stack := m.Layers[p.Y][p.X]
	if len(stack) < 2 {
		return false, nil, false
	}
	// Check top-down for a door item (closed door is blocking, open door is non-blocking at cid+1 or cid+2)
	for i := len(stack) - 1; i >= 1; i-- {
		cid := stack[i]
		if blockingIDs[cid] {
			// Try opening: cid+1 or cid+2 that is non-blocking
			for delta := uint32(1); delta <= 2; delta++ {
				if !blockingIDs[cid+delta] {
					stack[i] = cid + delta
					m.recalcWalkable(p, blockingIDs)
					return true, stack, true
				}
			}
		} else {
			// Try closing: cid-1 or cid-2 that is blocking
			for delta := uint32(1); delta <= 2; delta++ {
				if cid > delta && blockingIDs[cid-delta] {
					stack[i] = cid - delta
					m.recalcWalkable(p, blockingIDs)
					return true, stack, false
				}
			}
		}
	}
	return false, nil, false
}

func (m *MapTemplate) recalcWalkable(p Pos, blockingIDs map[uint32]bool) {
	stack := m.Layers[p.Y][p.X]
	walkable := len(stack) > 0
	for _, cid := range stack {
		if blockingIDs != nil && blockingIDs[cid] {
			walkable = false
			break
		}
	}
	m.Walkable[p.Y*m.Width+p.X] = walkable
}
