import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { IconHelpCircle, IconMenu, IconClose } from './Icons.jsx';

export default function AppHeader({
  logoTo = '/',
  onOpenHelp,
  helpButtonRef,
  staffNav = null,
  staffName = '',
  showHelp = true,
}) {
  const [logoFailed, setLogoFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link className="site-brand" to={logoTo} aria-label="DES Pune University home">
          {!logoFailed ? (
            <img
              className="site-brand__logo"
              src="/despu-logo.png"
              alt="DES Pune University"
              onError={() => setLogoFailed(true)}
            />
          ) : (
            <span className="site-brand__fallback">DES Pune University</span>
          )}
        </Link>

        <div className="site-header__right">
          {staffNav && (
            <>
              <nav
                className={`site-header__nav site-header__nav--staff${menuOpen ? ' open' : ''}`}
                aria-label="Portal navigation"
                onClick={(e) => {
                  if (e.target.closest('a, button')) setMenuOpen(false);
                }}
              >
                {staffNav}
              </nav>
              {staffName && <span className="header-user-chip">{staffName}</span>}
              <button
                type="button"
                className="header-menu-toggle"
                aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
              >
                {menuOpen ? <IconClose size={20} /> : <IconMenu size={20} />}
              </button>
            </>
          )}

          {showHelp && (
            <button
              ref={helpButtonRef}
              type="button"
              className="header-help-btn"
              onClick={onOpenHelp}
              aria-haspopup="dialog"
            >
              <IconHelpCircle size={20} />
              <span className="header-help-btn__label">Need help?</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
