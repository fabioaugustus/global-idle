package world

import "container/heap"

type astarNode struct {
	pos Pos
	g   int
	f   int
	idx int
}

type nodeHeap []*astarNode

func (h nodeHeap) Len() int           { return len(h) }
func (h nodeHeap) Less(i, j int) bool { return h[i].f < h[j].f }
func (h nodeHeap) Swap(i, j int) {
	h[i], h[j] = h[j], h[i]
	h[i].idx = i
	h[j].idx = j
}
func (h *nodeHeap) Push(x any) {
	n := x.(*astarNode)
	n.idx = len(*h)
	*h = append(*h, n)
}
func (h *nodeHeap) Pop() any {
	old := *h
	n := len(old)
	item := old[n-1]
	*h = old[:n-1]
	return item
}

var dirs = [4]Pos{{X: 0, Y: -1}, {X: 1, Y: 0}, {X: 0, Y: 1}, {X: -1, Y: 0}}

// FindNextStep returns the next tile along the shortest path from start toward goal (or start if blocked/reached).
func FindNextStep(m *MapTemplate, start, goal Pos, occupied map[Pos]bool, adjacentOnly bool) Pos {
	if start == goal {
		return start
	}
	if adjacentOnly && Chebyshev(start, goal) <= 1 {
		return start
	}

	open := &nodeHeap{}
	heap.Init(open)
	startNode := &astarNode{pos: start, g: 0, f: Manhattan(start, goal)}
	heap.Push(open, startNode)

	cameFrom := make(map[Pos]Pos, 64)
	gScore := map[Pos]int{start: 0}
	closed := make(map[Pos]bool, 64)

	expanded := 0
	const maxExpand = 350

	var bestReached Pos
	bestDist := Manhattan(start, goal)
	found := false

	for open.Len() > 0 && expanded < maxExpand {
		curr := heap.Pop(open).(*astarNode)
		if closed[curr.pos] {
			continue
		}
		closed[curr.pos] = true
		expanded++

		d := Manhattan(curr.pos, goal)
		if d < bestDist {
			bestDist = d
			bestReached = curr.pos
		}

		if curr.pos == goal || (adjacentOnly && Chebyshev(curr.pos, goal) <= 1) {
			bestReached = curr.pos
			found = true
			break
		}

		for _, dir := range dirs {
			next := Pos{X: curr.pos.X + dir.X, Y: curr.pos.Y + dir.Y, Z: start.Z}
			if closed[next] || !m.IsWalkable(next) {
				continue
			}
			if next != goal && occupied != nil && occupied[next] {
				continue
			}
			tentativeG := curr.g + 1
			if prevG, ok := gScore[next]; !ok || tentativeG < prevG {
				cameFrom[next] = curr.pos
				gScore[next] = tentativeG
				heap.Push(open, &astarNode{
					pos: next,
					g:   tentativeG,
					f:   tentativeG + Manhattan(next, goal),
				})
			}
		}
	}

	if !found && bestReached == (Pos{}) {
		return start
	}

	// Reconstruct first step from start
	step := bestReached
	for {
		prev, ok := cameFrom[step]
		if !ok {
			return start
		}
		if prev == start {
			return step
		}
		step = prev
	}
}
