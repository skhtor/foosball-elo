import { Link, NavLink } from 'react-router-dom'

// Site header: the app name, then real links styled as tabs.
// NavLink sets aria-current="page" on the active one.
function Navigation() {
  const isPublicBuild = import.meta.env.VITE_PUBLIC_ONLY === 'true'
  const cls = ({ isActive }) => `nav-link${isActive ? ' nav-link-active' : ''}`

  return (
    <header className="site-header">
      <Link to="/" className="brand">Foosball Elo</Link>
      <nav aria-label="Main" className="nav">
        <NavLink to="/" end className={cls}>Leaderboard</NavLink>
        <NavLink to="/tournaments" className={cls}>Tournaments</NavLink>
        {!isPublicBuild && (
          <>
            <NavLink to="/games" className={cls}>Games</NavLink>
            <NavLink to="/add-player" className={cls}>Players</NavLink>
          </>
        )}
      </nav>
    </header>
  )
}

export default Navigation
