import { useId, useRef, useState } from 'react'
import PlayerPicker from './components/PlayerPicker'
import ScoreField from './components/ScoreField'
import Toast from './components/Toast'
import { post, del, errorMessage } from './api'
import { parseRequiredScores, scorePreview } from './tournaments/scores'

const EMPTY_TEAMS = { team1: [null, null], team2: [null, null] }

function RecordGame({ players, onError, onRecorded }) {
  const id = useId()
  const formRef = useRef(null)
  const scoreRefs = { a: useRef(null), b: useRef(null) }
  const [gameType, setGameType] = useState('singles')
  const [teams, setTeams] = useState(EMPTY_TEAMS)
  const [scores, setScores] = useState({ a: '', b: '' })
  const [problem, setProblem] = useState({ message: '', scoreInvalid: false })
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)

  const perTeam = gameType === 'doubles' ? 2 : 1
  const chosen = (team) => teams[team].slice(0, perTeam).filter(Boolean)
  const allChosen = [...chosen('team1'), ...chosen('team2')]
  const ready = chosen('team1').length === perTeam && chosen('team2').length === perTeam
  const nameOf = (pid) => players.find(p => p.id === pid)?.name
  const names = (team) => chosen(team).map(nameOf).join(' + ')
  const teamLabel = (team) => (chosen(team).length === perTeam ? names(team) : team === 'team1' ? 'Team 1' : 'Team 2')
  const errorId = `${id}-error`

  const setPlayer = (team, slot, pid) => {
    setTeams(t => ({ ...t, [team]: t[team].map((v, i) => (i === slot ? pid : v)) }))
  }

  const setScore = (key) => (value) => setScores(s => ({ ...s, [key]: value }))

  const focusFirstEmptyPicker = () => {
    const inputs = formRef.current?.querySelectorAll('.team-pickers input[role="combobox"]') || []
    for (const input of inputs) {
      if (!input.value) {
        input.focus()
        return
      }
    }
    inputs[0]?.focus()
  }

  const recordGame = async (e) => {
    e.preventDefault()
    if (saving) return
    if (!ready) {
      setProblem({ message: 'Choose all players.', scoreInvalid: false })
      focusFirstEmptyPicker()
      return
    }
    const parsed = parseRequiredScores(scores.a, scores.b)
    if (parsed.error) {
      setProblem({ message: parsed.error, scoreInvalid: true })
      scoreRefs[parsed.field].current?.focus()
      return
    }
    setProblem({ message: '', scoreInvalid: false })

    const team1 = chosen('team1')
    const team2 = chosen('team2')
    const label1 = names('team1')
    const label2 = names('team2')
    const { score_a, score_b } = parsed.scores
    setSaving(true)
    let created
    try {
      created = await post('/games', {
        game_type: gameType,
        teams: [
          { player_ids: team1, score: score_a },
          { player_ids: team2, score: score_b },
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
    setScores({ a: '', b: '' })
    onError('')
    onRecorded()
    const aWon = score_a > score_b
    setToast({
      gameId: created?.id,
      message: `${aWon ? label1 : label2} beat ${aWon ? label2 : label1}, ${Math.max(score_a, score_b)}–${Math.min(score_a, score_b)}.`,
    })
  }

  const undoRecorded = async () => {
    const { gameId } = toast
    setToast(null)
    try {
      await del(`/games/${gameId}`)
    } catch (err) {
      onError(errorMessage(err))
      return
    }
    onRecorded()
  }

  const preview = ready ? scorePreview(names('team1'), names('team2'), scores.a, scores.b) : ''
  const shown = problem.message

  return (
    <section className="section" aria-labelledby="record-title">
      <h2 id="record-title">Record a game</h2>
      <form ref={formRef} onSubmit={recordGame} className="page" noValidate>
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
                  exclude={allChosen.filter(pid => pid !== teams[team][slot])}
                  onChange={(pid) => setPlayer(team, slot, pid)}
                />
              ))}
              <ScoreField
                id={`${id}-${team}-score`}
                label={`${teamLabel(team)} score`}
                value={t === 0 ? scores.a : scores.b}
                onChange={setScore(t === 0 ? 'a' : 'b')}
                inputRef={scoreRefs[t === 0 ? 'a' : 'b']}
                describedBy={shown ? errorId : undefined}
                invalid={problem.scoreInvalid}
              />
            </fieldset>
          ))}
        </div>

        <p className="score-preview" aria-live="polite">{preview}</p>
        {shown && <p id={errorId} role="alert" className="form-error">{shown}</p>}

        <div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving...' : 'Record game'}
          </button>
        </div>
      </form>
      {toast && (
        <Toast
          message={toast.message}
          actions={[{ label: 'Undo', onClick: undoRecorded }]}
          onDismiss={() => setToast(null)}
        />
      )}
    </section>
  )
}

export default RecordGame
