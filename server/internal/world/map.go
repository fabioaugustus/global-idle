package world

import (
	"strconv"

	"tibia-idle/server/internal/datapack"
)

type Pos struct {
	X int `json:"x"`
	Y int `json:"y"`
	Z int `json:"z,omitempty"`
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

// MapTemplate is shared in memory across all instances of a hunt or hub.
type MapTemplate struct {
	ID            string
	Name          string
	Width         int
	Height        int
	DefaultZ      int
	Tiles         []byte
	Walkable      []bool
	Layers        [][][]uint32
	Floors        map[int][][][]uint32
	FloorWalkable map[int][]bool
	Teleports     map[Pos]Pos
}

func NewMapTemplate(mf *datapack.MapFile, blockingIDs, groundIDs map[uint32]bool, floorChanges map[uint32]string) *MapTemplate {
	mt := &MapTemplate{
		ID:            mf.ID,
		Name:          mf.Name,
		Width:         mf.Width,
		Height:        mf.Height,
		DefaultZ:      mf.DefaultZ,
		Tiles:         make([]byte, mf.Width*mf.Height),
		Walkable:      make([]bool, mf.Width*mf.Height),
		Layers:        mf.Layers,
		Floors:        make(map[int][][][]uint32),
		FloorWalkable: make(map[int][]bool),
	}

	if len(mf.Floors) > 0 {
		for zStr, grid := range mf.Floors {
			z, err := strconv.Atoi(zStr)
			if err != nil {
				continue
			}
			mt.Floors[z] = grid
			walk := make([]bool, mf.Width*mf.Height)
			for y := 0; y < mf.Height; y++ {
				for x := 0; x < mf.Width; x++ {
					walk[y*mf.Width+x] = isStackWalkable(grid[y][x], blockingIDs, groundIDs, floorChanges)
				}
			}
			mt.FloorWalkable[z] = walk
		}
		if defWalk, ok := mt.FloorWalkable[mt.DefaultZ]; ok {
			mt.Walkable = defWalk
			mt.Layers = mt.Floors[mt.DefaultZ]
		}
		return mt
	}

	if len(mf.Layers) > 0 {
		for y := 0; y < mf.Height; y++ {
			for x := 0; x < mf.Width; x++ {
				idx := y*mf.Width + x
				mt.Tiles[idx] = '.'
				mt.Walkable[idx] = isStackWalkable(mf.Layers[y][x], blockingIDs, groundIDs, floorChanges)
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

func isStackWalkable(stack []uint32, blockingIDs, groundIDs map[uint32]bool, floorChanges map[uint32]string) bool {
	if len(stack) == 0 {
		return false
	}
	// Stairs / ramps / holes are always step-able so the player triggers floorchange
	for _, cid := range stack {
		if floorChanges != nil && floorChanges[cid] != "" {
			return true
		}
	}
	hasGround := len(groundIDs) == 0 // if no ground index loaded, fallback to len(stack) > 0
	for _, cid := range stack {
		if groundIDs != nil && groundIDs[cid] {
			hasGround = true
		}
		if blockingIDs != nil && blockingIDs[cid] {
			return false
		}
	}
	return hasGround
}

func (m *MapTemplate) InBounds(p Pos) bool {
	return p.X >= 0 && p.Y >= 0 && p.X < m.Width && p.Y < m.Height
}

func (m *MapTemplate) IsWalkable(p Pos) bool {
	if !m.InBounds(p) {
		return false
	}
	if len(m.FloorWalkable) > 0 {
		z := p.Z
		if z == 0 {
			z = m.DefaultZ
		}
		if walk, ok := m.FloorWalkable[z]; ok {
			return walk[p.Y*m.Width+p.X]
		}
		return false
	}
	return m.Walkable[p.Y*m.Width+p.X]
}

func (m *MapTemplate) StackAt(p Pos) []uint32 {
	if !m.InBounds(p) {
		return nil
	}
	if len(m.Floors) > 0 {
		z := p.Z
		if z == 0 {
			z = m.DefaultZ
		}
		if grid, ok := m.Floors[z]; ok {
			return grid[p.Y][p.X]
		}
		return nil
	}
	if len(m.Layers) > 0 {
		return m.Layers[p.Y][p.X]
	}
	return nil
}

func (m *MapTemplate) FloorChangeAt(p Pos, floorChanges map[uint32]string) string {
	if floorChanges == nil {
		return ""
	}
	stack := m.StackAt(p)
	for i := len(stack) - 1; i >= 0; i-- {
		if fc := floorChanges[stack[i]]; fc != "" {
			return fc
		}
	}
	return ""
}

func (m *MapTemplate) TileAt(p Pos) byte {
	if !m.InBounds(p) {
		return '#'
	}
	return m.Tiles[p.Y*m.Width+p.X]
}

// UseInteractableAt applies ONLY official Canary datapack interactions (doors, windows, transformOnUse, ladders, sewers).
// Walls and non-interactive items are NEVER mutated.
func (m *MapTemplate) UseInteractableAt(
	p Pos,
	blockingIDs, groundIDs map[uint32]bool,
	floorChanges map[uint32]string,
	inter datapack.CanaryInteractions,
) (bool, []uint32, string) {
	if !m.InBounds(p) {
		return false, nil, "none"
	}
	stack := m.StackAt(p)
	if len(stack) == 0 {
		return false, nil, "none"
	}
	for i := len(stack) - 1; i >= 0; i-- {
		cid := stack[i]
		if inter.Depots[cid] {
			return false, nil, "depot"
		}
		if inter.LaddersUp[cid] {
			return false, nil, "ladder_up"
		}
		if inter.SewersDown[cid] {
			return false, nil, "sewer_down"
		}
		if inter.RopeSpots[cid] {
			return false, nil, "rope_spot"
		}
		if inter.LockedDoors[cid] {
			return false, nil, "locked"
		}
		if target, ok := inter.Doors[cid]; ok {
			stack[i] = target
			m.recalcWalkable(p, blockingIDs, groundIDs, floorChanges)
			return true, stack, "door"
		}
		if target, ok := inter.Windows[cid]; ok {
			stack[i] = target
			m.recalcWalkable(p, blockingIDs, groundIDs, floorChanges)
			return true, stack, "window"
		}
		if target, ok := inter.UseTransforms[cid]; ok {
			stack[i] = target
			m.recalcWalkable(p, blockingIDs, groundIDs, floorChanges)
			return true, stack, "use"
		}
	}
	return false, nil, "none"
}

// RotateItemAt rotates a rotatable furniture item using Canary's official items.xml rotateTo table.
func (m *MapTemplate) RotateItemAt(
	p Pos,
	blockingIDs, groundIDs map[uint32]bool,
	floorChanges map[uint32]string,
	inter datapack.CanaryInteractions,
) (bool, []uint32) {
	if !m.InBounds(p) {
		return false, nil
	}
	stack := m.StackAt(p)
	for i := len(stack) - 1; i >= 0; i-- {
		if target, ok := inter.RotateTo[stack[i]]; ok {
			stack[i] = target
			m.recalcWalkable(p, blockingIDs, groundIDs, floorChanges)
			return true, stack
		}
	}
	return false, nil
}

func (m *MapTemplate) recalcWalkable(p Pos, blockingIDs, groundIDs map[uint32]bool, floorChanges map[uint32]string) {
	stack := m.StackAt(p)
	w := isStackWalkable(stack, blockingIDs, groundIDs, floorChanges)
	if len(m.FloorWalkable) > 0 {
		z := p.Z
		if z == 0 {
			z = m.DefaultZ
		}
		if walk, ok := m.FloorWalkable[z]; ok {
			walk[p.Y*m.Width+p.X] = w
		}
		return
	}
	m.Walkable[p.Y*m.Width+p.X] = w
}
