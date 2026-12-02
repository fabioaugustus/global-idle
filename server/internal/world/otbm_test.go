package world

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLoadCanaryOTBM(t *testing.T) {
	p := filepath.Clean("../../../datapack/maps/canary.otbm")
	if _, err := os.Stat(p); err != nil {
		t.Skip("canary.otbm not present")
	}
	reg, err := LoadOTBMRegion(p, 0, 0, 0, 40, 30)
	if err != nil {
		t.Fatalf("LoadOTBMRegion: %v", err)
	}
	if len(reg.Towns) == 0 {
		t.Fatalf("expected at least 1 town in canary.otbm")
	}
	nonEmpty := 0
	for y := 0; y < reg.Height; y++ {
		for x := 0; x < reg.Width; x++ {
			if len(reg.Layers[y][x]) > 0 {
				nonEmpty++
			}
		}
	}
	t.Logf("Towns: %+v | Origin=(%d,%d,z=%d) | Non-empty tiles=%d/%d",
		reg.Towns, reg.OriginX, reg.OriginY, reg.Z, nonEmpty, reg.Width*reg.Height)
	if nonEmpty == 0 {
		t.Fatalf("expected non-empty tiles around temple")
	}
}
