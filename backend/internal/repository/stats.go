package repository

import (
	"context"

	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
)

// All "won" values below come from the participant_results view, which derives
// the result from game scores.

func (r *Repository) GetPlayerStats(ctx context.Context, playerID int) (*models.PlayerStats, error) {
	var stats models.PlayerStats

	err := r.db.QueryRow(ctx, `
		SELECT
			COUNT(*) AS total_games,
			COALESCE(AVG(CASE WHEN pr.won THEN 1.0 ELSE 0.0 END), 0) AS win_rate,
			COALESCE(AVG(pr.rating_after - pr.rating_before), 0) AS avg_rating_change
		FROM participant_results pr
		WHERE pr.player_id = $1`, playerID).
		Scan(&stats.TotalGames, &stats.WinRate, &stats.AvgRatingChange)
	if err != nil {
		return nil, err
	}

	err = r.db.QueryRow(ctx, `
		SELECT COALESCE(MAX(pr.rating_after), 1500) AS peak_rating
		FROM participant_results pr
		WHERE pr.player_id = $1`, playerID).
		Scan(&stats.PeakRating)
	if err != nil {
		return nil, err
	}

	rows, err := r.db.Query(ctx, `
		SELECT pr.won
		FROM participant_results pr
		WHERE pr.player_id = $1
		ORDER BY pr.played_at DESC, pr.game_id DESC
		LIMIT 20`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []bool
	for rows.Next() {
		var won bool
		if err := rows.Scan(&won); err != nil {
			return nil, err
		}
		results = append(results, won)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if len(results) > 0 {
		currentWon := results[0]
		for i, won := range results {
			if won != currentWon {
				break
			}
			if currentWon {
				stats.CurrentStreak = i + 1
			} else {
				stats.CurrentStreak = -(i + 1)
			}
		}

		maxWin, maxLose := 0, 0
		currentWinStreak, currentLoseStreak := 0, 0
		for _, won := range results {
			if won {
				currentWinStreak++
				currentLoseStreak = 0
				if currentWinStreak > maxWin {
					maxWin = currentWinStreak
				}
			} else {
				currentLoseStreak++
				currentWinStreak = 0
				if currentLoseStreak > maxLose {
					maxLose = currentLoseStreak
				}
			}
		}
		stats.LongestWinStreak = maxWin
		stats.LongestLoseStreak = maxLose
	}

	return &stats, nil
}

func (r *Repository) GetPlayerHeadToHead(ctx context.Context, playerID int) ([]models.HeadToHead, error) {
	rows, err := r.db.Query(ctx, `
		WITH opponent_results AS (
			SELECT
				opp.player_id AS opponent_id,
				p2.name AS opponent_name,
				me.won AS player_won,
				ROW_NUMBER() OVER (PARTITION BY opp.player_id ORDER BY me.played_at DESC, me.game_id DESC) AS rn
			FROM participant_results me
			JOIN participant_results opp
			  ON opp.game_id = me.game_id AND opp.team <> me.team  -- opponents only, never the partner
			JOIN players p2 ON p2.id = opp.player_id
			WHERE me.player_id = $1
		)
		SELECT
			opponent_id,
			opponent_name,
			COUNT(*) AS total_games,
			SUM(CASE WHEN player_won THEN 1 ELSE 0 END) AS wins,
			COUNT(*) - SUM(CASE WHEN player_won THEN 1 ELSE 0 END) AS losses,
			CASE WHEN BOOL_OR(player_won) FILTER (WHERE rn = 1) THEN 'win' ELSE 'loss' END AS last_result
		FROM opponent_results
		GROUP BY opponent_id, opponent_name
		ORDER BY total_games DESC, opponent_name`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	headToHead := []models.HeadToHead{}
	for rows.Next() {
		var h2h models.HeadToHead
		if err := rows.Scan(&h2h.OpponentID, &h2h.OpponentName, &h2h.TotalGames, &h2h.Wins, &h2h.Losses, &h2h.LastResult); err != nil {
			return nil, err
		}
		if h2h.TotalGames > 0 {
			h2h.WinRate = float64(h2h.Wins) / float64(h2h.TotalGames)
		}
		headToHead = append(headToHead, h2h)
	}
	return headToHead, rows.Err()
}

func (r *Repository) GetPlayerRatingHistory(ctx context.Context, playerID int) ([]models.RatingHistoryPoint, error) {
	rows, err := r.db.Query(ctx, `
		SELECT pr.played_at, pr.rating_after, pr.game_id
		FROM participant_results pr
		WHERE pr.player_id = $1
		ORDER BY pr.played_at ASC, pr.game_id ASC`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	history := []models.RatingHistoryPoint{}
	for rows.Next() {
		var point models.RatingHistoryPoint
		if err := rows.Scan(&point.Date, &point.Rating, &point.GameID); err != nil {
			return nil, err
		}
		history = append(history, point)
	}
	return history, rows.Err()
}

func (r *Repository) GetPlayerRecentGames(ctx context.Context, playerID int) ([]models.RecentGame, error) {
	rows, err := r.db.Query(ctx, `
		SELECT
			me.game_id,
			me.played_at,
			me.won,
			COALESCE(
				(SELECT STRING_AGG(p.name, ', ' ORDER BY p.name)
				 FROM game_participants gp
				 JOIN players p ON p.id = gp.player_id
				 WHERE gp.game_id = me.game_id AND gp.team <> me.team),
				'Unknown') AS opponent,
			me.game_type
		FROM participant_results me
		WHERE me.player_id = $1
		ORDER BY me.played_at DESC, me.game_id DESC
		LIMIT 10`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	games := []models.RecentGame{}
	for rows.Next() {
		var game models.RecentGame
		if err := rows.Scan(&game.GameID, &game.Date, &game.Won, &game.Opponent, &game.GameType); err != nil {
			return nil, err
		}
		games = append(games, game)
	}
	return games, rows.Err()
}
