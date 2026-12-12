import { NavLink } from 'react-router-dom'

// Real links styled as buttons; NavLink sets aria-current="page" on the active one.
function Navigation() {
  const isPublicBuild = import.meta.env.VITE_PUBLIC_ONLY === 'true'
  const cls = ({ isActive }) => `nav-link${isActive ? ' nav-link-active' : ''}`

  return (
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
  )
}

export default Navigation
