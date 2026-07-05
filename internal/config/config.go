package config

import (
	"os"
	"strconv"
)

type Config struct {
	Port      int
	PublicDir string
}

func Load() Config {
	port := 3803
	if v := os.Getenv("PORT"); v != "" {
		if p, err := strconv.Atoi(v); err == nil {
			port = p
		}
	}

	publicDir := "public"
	if v := os.Getenv("PUBLIC_DIR"); v != "" {
		publicDir = v
	}

	return Config{
		Port:      port,
		PublicDir: publicDir,
	}
}
