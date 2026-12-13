import { useState } from 'react'
import PlayerPicker from './components/PlayerPicker'
import { post, errorMessage } from './api'

const EMPTY_TEAMS = { team1: [null, null], team2: [null, null] }

function RecordGame({ players, onError, onRecorded }) {
  const [gameType, setGameType] = useState('singles')
  const [teams, setTeams] = useState(EMPTY_TEAMS)
  const [winner, setWinner] = useState('team1')
  const [saving, setSaving] = useState(false)

  const perTeam = gameType === 'doubles' ? 2 : 1
  const chosen = (team) => teams[team].slice(0, perTeam).filter(Boolean)
  const allChosen = [...chosen('team1'), ...chosen('team2')]
  const ready = chosen('team1').length === perTeam && chosen('team2').length === perTeam
  const nameOf = (id) => players.find(p => p.id === id)?.name
  const teamLabel = (team) => chosen(team).map(nameOf).join(' + ') || (team === 'team1' ? 'Team 1' : 'Team 2')

  const setPlayer = (team, slot, id) => {
    setTeams(t => ({ ...t, [team]: t[team].map((v, i) => (i === slot ? id : v)) }))
  }

  const recordGame = async (e) => {
    e.preventDefault()
    if (!ready) return
    setSaving(true)
    try {
      await post('/games', {
        game_type: gameType,
        teams: [
          { player_ids: chosen('team1'), score: winner === 'team1' ? 10 : 0 },
          { player_ids: chosen('team2'), score: winner === 'team2' ? 10 : 0 },
        ],
      })
    } catch (err) {
      // Keep the form as it is so nothing has to be re-entered.
      onError(errorMessage(err))
      return
    } finally {
      setSaving(false)
    }

    setTeams(EMPTY_TEAMS)
    setWinner('team1')
    onError('')
    onRecorded()
  }

  return (
    <section className="section" aria-labelledby="record-title">
      <h2 id="record-title">Record a game</h2>
      <form onSubmit={recordGame} className="page">
        <fieldset>
          <legend>Game type</legend>
          <div className="choices-inline">
            {[['singles', 'Singles'], ['doubles', 'Doubles']].map(([value, label]) => (
              <label key={value} className="choice">
                <input type="radio" name="game-type" value={value} checked={gameType === value} onChange={() => setGameType(value)} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="team-pickers">
          {['team1', 'team2'].map((team, t) => (
            <fieldset key={team}>
              <legend>Team {t + 1}</legend>
              {Array.from({ length: perTeam }, (_, slot) => (
                <PlayerPicker
                  key={`${team}-${slot}-${gameType}`}
                  label={slot === 0 ? 'Player' : 'Partner'}
                  context={`Team ${t + 1}`}
                  players={players}
                  value={teams[team][slot]}
                  exclude={allChosen.filter(id => id !== teams[team][slot])}
                  onChange={(id) => setPlayer(team, slot, id)}
                />
              ))}
            </fieldset>
          ))}
        </div>

        <fieldset>
          <legend>Winner</legend>
          <div className="choices-inline">
            {['team1', 'team2'].map(team => (
              <label key={team} className="choice">
                <input type="radio" name="winner" value={team} checked={winner === team} onChange={() => setWinner(team)} />
                {teamLabel(team)}
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <button type="submit" className="btn btn-primary" disabled={!ready || saving}>
            {saving ? 'Saving...' : 'Record game'}
          </button>
        </div>
      </form>
    </section>
  )
}

export default RecordGame
