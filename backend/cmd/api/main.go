package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
	"github.com/sassoonkuyumcian/foosball-elo/internal/events"
	"github.com/sassoonkuyumcian/foosball-elo/internal/handlers"
	appmiddleware "github.com/sassoonkuyumcian/foosball-elo/internal/middleware"
	"github.com/sassoonkuyumcian/foosball-elo/internal/migrate"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
	"github.com/sassoonkuyumcian/foosball-elo/migrations"
)

func main() {
	godotenv.Load()

	dbURL := getEnv("DATABASE_URL", "postgres://foosball:foosball@localhost:5432/foosball?sslmode=disable")
	port := getEnv("PORT", "8080")

	// Writes (POST, PUT, DELETE) need a shared token. Failing closed means a
	// deploy without WRITE_TOKEN refuses to start instead of leaving writes open.
	writeToken := os.Getenv("WRITE_TOKEN")
	insecureWrites := os.Getenv("ALLOW_INSECURE_WRITES") == "true"
	if writeToken == "" && !insecureWrites {
		log.Fatal("WRITE_TOKEN is not set. Set it, or set ALLOW_INSECURE_WRITES=true for local development only.")
	}

	pool, err := pgxpool.New(context.Background(), dbURL)
	if err != nil {
		log.Fatal("Unable to connect to database:", err)
	}
	defer pool.Close()

	if err := pool.Ping(context.Background()); err != nil {
		log.Fatal("Unable to ping database:", err)
	}

	if os.Getenv("SKIP_MIGRATIONS") == "true" {
		log.Println("WARNING: SKIP_MIGRATIONS=true, not applying database migrations")
	} else if _, err := migrate.Run(context.Background(), pool, migrations.FS, log.Printf); err != nil {
		log.Fatal("Database migration failed: ", err)
	}

	repo := repository.New(pool)
	broker := events.NewBroker()
	handler := handlers.New(repo, broker)

	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{"http://localhost:5173", "http://localhost:3000"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		AllowCredentials: false,
		MaxAge:           300,
	}))

	r.Route("/api", func(r chi.Router) {
		if writeToken != "" {
			r.Use(appmiddleware.RequireWriteToken(writeToken))
		} else {
			log.Println("WARNING: ALLOW_INSECURE_WRITES=true, anyone who can reach this server can change data")
		}
		r.Get("/health", handler.Health)
		r.Get("/players", handler.ListPlayers)
		r.Post("/players", handler.CreatePlayer)
		r.Get("/players/{id}", handler.GetPlayer)
		r.Get("/players/{id}/stats", handler.GetPlayerStats)
		r.Get("/players/{id}/head-to-head", handler.GetPlayerHeadToHead)
		r.Get("/players/{id}/rating-history", handler.GetPlayerRatingHistory)
		r.Get("/players/{id}/recent-games", handler.GetPlayerRecentGames)
		r.Put("/players/{id}", handler.UpdatePlayer)
		r.Post("/players/{id}/archive", handler.ArchivePlayer)
		r.Post("/players/{id}/unarchive", handler.UnarchivePlayer)
		r.Delete("/players/{id}", handler.DeletePlayer)
		r.Get("/games", handler.ListGames)
		r.Post("/games", handler.CreateGame)
		r.Put("/games/{id}", handler.UpdateGame)
		r.Delete("/games/{id}", handler.DeleteGame)
		r.Get("/leaderboard", handler.Leaderboard)
		r.Get("/tournaments", handler.ListTournaments)
		r.Post("/tournaments", handler.CreateTournament)
		r.Get("/tournaments/{id}", handler.GetTournament)
		r.Delete("/tournaments/{id}", handler.DeleteTournament)
		r.Get("/tournaments/{id}/events", handler.TournamentEvents)
		r.Post("/tournaments/{id}/knockout", handler.StartKnockout)
		r.Post("/tournaments/{id}/archive", handler.ArchiveTournament)
		r.Post("/tournaments/{id}/unarchive", handler.UnarchiveTournament)
		r.Post("/tournaments/{id}/matches/{matchID}/result", handler.RecordResult)
		r.Put("/tournaments/{id}/matches/{matchID}/result", handler.CorrectResult)
		r.Delete("/tournaments/{id}/matches/{matchID}/result", handler.UndoResult)
		r.Put("/tournaments/{id}/rounds", handler.SetRotatingRounds)
		r.Post("/tournaments/{id}/rotating/{matchID}/result", handler.RecordRotatingResult)
		r.Put("/tournaments/{id}/rotating/{matchID}/result", handler.CorrectRotatingResult)
		r.Delete("/tournaments/{id}/rotating/{matchID}/result", handler.UndoRotatingResult)
		r.Put("/tournaments/{id}/game-minutes", handler.SetGameMinutes)
		r.Post("/tournaments/{id}/matches/{matchID}/clock", handler.MatchClock)
		r.Post("/tournaments/{id}/matches/{matchID}/live-score", handler.MatchLiveScore)
		r.Post("/tournaments/{id}/rotating/{matchID}/clock", handler.RotatingClock)
		r.Post("/tournaments/{id}/rotating/{matchID}/live-score", handler.RotatingLiveScore)
	})

	srv := &http.Server{
		Addr:         ":" + port,
		Handler:      r,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 15 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	// Event streams never end on their own, so Shutdown would wait out its
	// timeout. Closing the broker ends them.
	srv.RegisterOnShutdown(broker.Close)

	go func() {
		log.Printf("Server starting on port %s", port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatal("Server failed to start:", err)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	log.Println("Shutting down server...")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if err := srv.Shutdown(ctx); err != nil {
		log.Fatal("Server forced to shutdown:", err)
	}

	log.Println("Server exited")
}

func getEnv(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
