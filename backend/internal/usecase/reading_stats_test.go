package usecase

import (
	"testing"
	"time"

	"github.com/bookreading/backend/internal/domain"
)

func TestReadingStats(t *testing.T) {
	today := time.Date(2026, 3, 2, 0, 0, 0, 0, time.UTC)
	// days(0, 1) is today and yesterday, two chapters each
	days := func(ago ...int) []domain.ReadingDay {
		var out []domain.ReadingDay
		for _, n := range ago {
			out = append(out, domain.ReadingDay{Day: today.AddDate(0, 0, -n), Chapters: 2})
		}
		return out
	}
	for name, c := range map[string]struct {
		days []domain.ReadingDay
		want domain.ReadingStats
	}{
		"never read":                {nil, domain.ReadingStats{}},
		"first day":                 {days(0), domain.ReadingStats{StreakDays: 1, ChaptersPerDay: 2}},
		"across a month":            {days(0, 1, 2), domain.ReadingStats{StreakDays: 3, ChaptersPerDay: 2}},
		"not yet today":             {days(1, 2), domain.ReadingStats{StreakDays: 2, ChaptersPerDay: 1.3}},
		"a whole day missed":        {days(2, 3), domain.ReadingStats{ChaptersPerDay: 1}},
		"stops at the gap":          {days(0, 1, 3, 4), domain.ReadingStats{StreakDays: 2, ChaptersPerDay: 1.6}},
		"gap right after today":     {days(0, 2, 3), domain.ReadingStats{StreakDays: 1, ChaptersPerDay: 1.5}},
		"gap right after yesterday": {days(1, 3), domain.ReadingStats{StreakDays: 1, ChaptersPerDay: 1}},
	} {
		if got := readingStats(c.days, today); got != c.want {
			t.Errorf("%s: %+v, want %+v", name, got, c.want)
		}
	}
}

func TestDayInThailand(t *testing.T) {
	for at, want := range map[string]string{
		"2026-12-30T16:59:59Z": "2026-12-30", // 23:59 in Bangkok
		"2026-12-30T17:00:00Z": "2026-12-31", // midnight in Bangkok
	} {
		in, err := time.Parse(time.RFC3339, at)
		if err != nil {
			t.Fatal(err)
		}
		if got := dayInThailand(in).Format(time.DateOnly); got != want {
			t.Errorf("%s: %s, want %s", at, got, want)
		}
	}
}
