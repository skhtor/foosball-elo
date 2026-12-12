package tournament

// RoundRobin pairs every entrant with every other exactly once, using the
// circle method: the first entrant stays put and the rest rotate one place each
// round. With an odd number of entrants one sits out each round.
//
//	4 entrants (1-4)          5 entrants (one sits out each round)
//	round 1: 1v4  2v3         round 1: 2v5  3v4      (1 sits out)
//	round 2: 3v1  4v2         ...
//	round 3: 1v2  3v4
func RoundRobin(entrants []int) [][][2]int {
	if len(entrants) < 2 {
		return nil
	}
	ids := append([]int(nil), entrants...)
	if len(ids)%2 == 1 {
		ids = append(ids, 0) // 0 marks "sits out"
	}
	n := len(ids)

	rounds := make([][][2]int, 0, n-1)
	for r := 0; r < n-1; r++ {
		pairs := make([][2]int, 0, n/2)
		for i := 0; i < n/2; i++ {
			a, b := ids[i], ids[n-1-i]
			if a == 0 || b == 0 {
				continue
			}
			// Alternate sides for the fixed entrant so it isn't always "A".
			if i == 0 && r%2 == 1 {
				a, b = b, a
			}
			pairs = append(pairs, [2]int{a, b})
		}
		rounds = append(rounds, pairs)

		// Rotate everyone except ids[0] one place clockwise.
		last := ids[n-1]
		copy(ids[2:], ids[1:n-1])
		ids[1] = last
	}
	return rounds
}

// RoundRobinMatches turns RoundRobin pairings into round robin matches.
func RoundRobinMatches(entrants []int) []Match {
	var ms []Match
	for r, pairs := range RoundRobin(entrants) {
		for s, p := range pairs {
			ms = append(ms, Match{Stage: StageRoundRobin, Round: r + 1, Slot: s, A: p[0], B: p[1]})
		}
	}
	return ms
}

// SitsOut returns, for each round robin round, the entrant with no match that
// round. Rounds where everyone plays are left out.
func SitsOut(entrants []int, ms []Match) map[int]int {
	playing := make(map[int]map[int]bool)
	for _, m := range ms {
		if m.Stage != StageRoundRobin {
			continue
		}
		if playing[m.Round] == nil {
			playing[m.Round] = make(map[int]bool)
		}
		playing[m.Round][m.A] = true
		playing[m.Round][m.B] = true
	}
	out := make(map[int]int)
	for round, in := range playing {
		for _, e := range entrants {
			if !in[e] {
				out[round] = e
				break
			}
		}
	}
	return out
}
