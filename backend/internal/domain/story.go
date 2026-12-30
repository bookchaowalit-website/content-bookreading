package domain

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
)

// StoryPerson says who or what a name in the source is.
type StoryPerson struct {
	Name string `json:"name"`
	Who  string `json:"who"`
}

// Story is what a translator must remember after a chapter
// (the "story" of an ai-service /story/update answer).
type Story struct {
	People []StoryPerson `json:"people"`
	SoFar  string        `json:"so_far"`
}

// ChapterStory is a story and the chapter it runs up to.
type ChapterStory struct {
	ChapterNumber int   `json:"chapter_number" db:"chapter_number"`
	Story         Story `json:"story" db:"story"`
}

// Value stores the story as JSON.
func (s Story) Value() (driver.Value, error) {
	b, err := json.Marshal(s)
	return string(b), err
}

// Scan reads the JSON column.
func (s *Story) Scan(src any) error {
	b, ok := src.([]byte)
	if !ok {
		return fmt.Errorf("story: unexpected type %T", src)
	}
	return json.Unmarshal(b, s)
}
