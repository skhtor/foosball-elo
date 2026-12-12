import { BrowserRouter, Routes, Route } from 'react-router-dom'
import './index.css'
import Leaderboard from './Leaderboard.jsx'
import Game from './Game.jsx'
import AddPlayer from './AddPlayer.jsx'
import PlayerStats from './PlayerStats.jsx'
import UnlockDialog from './components/UnlockDialog.jsx'
import TournamentList from './tournaments/TournamentList.jsx'
import NewTournament from './tournaments/NewTournament.jsx'
import TournamentPage from './tournaments/TournamentPage.jsx'
import { consumeUnlockLink } from './api.js'

// A link like https://app/#unlock=<token> saves the write token once and clears the address bar.
consumeUnlockLink()

function AdminApp() {
  return (
    <BrowserRouter>
      <UnlockDialog />
      <Routes>
        <Route path="/" element={<Leaderboard />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/games" element={<Game />} />
        <Route path="/add-player" element={<AddPlayer />} />
        <Route path="/player/:playerId" element={<PlayerStats />} />
        <Route path="/tournaments" element={<TournamentList />} />
        <Route path="/tournaments/new" element={<NewTournament />} />
        <Route path="/tournaments/:tournamentId" element={<TournamentPage />} />
      </Routes>
    </BrowserRouter>
  )
}

export default AdminApp
