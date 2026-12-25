import { BrowserRouter, Routes, Route } from 'react-router-dom'
import './index.css'
import './App.css'
import Leaderboard from './Leaderboard.jsx'
import PlayerStats from './PlayerStats.jsx'
import TournamentList from './tournaments/TournamentList.jsx'
import TournamentPage from './tournaments/TournamentPage.jsx'
import TvView from './tournaments/TvView.jsx'

function PublicApp() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Leaderboard />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/player/:playerId" element={<PlayerStats />} />
        <Route path="/tournaments" element={<TournamentList readOnly />} />
        <Route path="/tournaments/:tournamentId" element={<TournamentPage readOnly />} />
        <Route path="/tv" element={<TvView />} />
        <Route path="/tv/:tournamentId" element={<TvView />} />
        <Route path="*" element={
          <div className="app">
            <main className="page">
              <section className="section">
                <h1>Page not available</h1>
                <p>This page is only on the organizer's version of the app.</p>
                <p><a href="/">Back to the leaderboard</a></p>
              </section>
            </main>
          </div>
        } />
      </Routes>
    </BrowserRouter>
  )
}

export default PublicApp
