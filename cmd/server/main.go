package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"gitlab.com/rootfox/rps.rootfox.cc/internal/config"
	"gitlab.com/rootfox/rps.rootfox.cc/internal/game"
	"gitlab.com/rootfox/rps.rootfox.cc/internal/httpx"
	"gitlab.com/rootfox/rps.rootfox.cc/internal/ws"
)

func main() {
	cfg := config.Load()

	store := game.NewStore()
	hub := ws.NewHub(store)
	engine := game.NewEngine(store, hub.OnEngineEvent)
	hub.SetEngine(engine)

	server := &httpx.Server{
		Store:     store,
		Hub:       hub,
		PublicDir: cfg.PublicDir,
	}

	addr := fmt.Sprintf(":%d", cfg.Port)
	httpServer := &http.Server{
		Addr:              addr,
		Handler:           server.Router(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("Rock–Paper–Scissors running at http://localhost%s", addr)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	engine.StopAll()
	_ = httpServer.Shutdown(ctx)
}
