import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { getStaff, getToken, setToken } from '../api.js';
import AppFooter from '../components/AppFooter.jsx';
import HelpDrawer from '../components/HelpDrawer.jsx';
import MasterExcelDialog from './MasterExcelDialog.jsx';
import {
  IconClipboardCheck,
  IconClose,
  IconDownload,
  IconEdit,
  IconFile,
  IconHelpCircle,
  IconLogOut,
  IconMenu,
  IconUsers,
} from '../components/Icons.jsx';
import './workspace.css';

const AdminNavGuardContext = createContext({
  setDirtyGuard: () => {},
});

export function useAdminDirtyGuard(isDirty) {
  const { setDirtyGuard } = useContext(AdminNavGuardContext);
  useEffect(() => {
    setDirtyGuard(Boolean(isDirty));
    return () => setDirtyGuard(false);
  }, [isDirty, setDirtyGuard]);
}

function BrandLogo({ onClick }) {
  const [failed, setFailed] = useState(false);
  return (
    <Link className="admin-ws__brand" to="/admin" aria-label="DES Pune University admin home" onClick={onClick}>
      {!failed ? (
        <img
          className="admin-ws__logo"
          src="/despu-logo.png"
          alt="DES Pune University"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="admin-ws__logo-fallback">DES Pune University</span>
      )}
    </Link>
  );
}

export default function AdminWorkspace({ contactEmail = '', showScrutiny = false }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const me = getStaff();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [dirtyGuard, setDirtyGuard] = useState(false);

  const sidebarRef = useRef(null);
  const menuBtnRef = useRef(null);
  const closeDrawerBtnRef = useRef(null);
  const bodyWrapRef = useRef(null);
  const excelTriggerRef = useRef(null);
  const helpTriggerRef = useRef(null);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  // Close mobile drawer on route change
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // Reset mobile drawer cleanly when returning to desktop width (> 900px)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(min-width: 901px)');
    const onChange = (e) => {
      if (e.matches) setDrawerOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Mobile drawer accessibility: scroll lock, inert background, focus trap, Escape, restore focus
  useEffect(() => {
    const bodyEl = bodyWrapRef.current;
    if (!drawerOpen) {
      if (bodyEl) bodyEl.removeAttribute('inert');
      return undefined;
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (bodyEl) bodyEl.setAttribute('inert', '');
    closeDrawerBtnRef.current?.focus();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDrawerOpen(false);
        return;
      }
      if (e.key === 'Tab' && sidebarRef.current) {
        const focusables = [
          ...sidebarRef.current.querySelectorAll(
            'a[href], button:not(:disabled), [tabindex]:not([tabindex="-1"])'
          ),
        ].filter((el) => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      if (bodyEl) bodyEl.removeAttribute('inert');
      if (menuBtnRef.current && menuBtnRef.current.offsetParent !== null) {
        menuBtnRef.current.focus();
      }
    };
  }, [drawerOpen]);

  // Never leave body inert on unmount
  useEffect(() => {
    const bodyEl = bodyWrapRef.current;
    return () => {
      bodyEl?.removeAttribute('inert');
      document.body.style.overflow = '';
    };
  }, []);

  if (!getToken() || me?.role !== 'admin') {
    return null;
  }

  const isApplicationsActive =
    pathname === '/admin' || pathname === '/admin/' || pathname.startsWith('/admin/applications/');

  const confirmLeaveIfDirty = (e, targetPath) => {
    if (pathname === targetPath) {
      closeDrawer();
      return;
    }
    if (dirtyGuard) {
      const ok = window.confirm('You have unsaved changes. Leave this page and discard them?');
      if (!ok) {
        e.preventDefault();
        return;
      }
    }
    closeDrawer();
  };

  const handleSignOut = () => {
    if (dirtyGuard && !window.confirm('You have unsaved changes. Sign out and discard them?')) {
      return;
    }
    closeDrawer();
    setToken(null);
    nav('/admin/login');
  };

  return (
    <AdminNavGuardContext.Provider value={{ setDirtyGuard }}>
      <div className="admin-ws">
        {/* Mobile backdrop */}
        <div
          className={`admin-ws__backdrop${drawerOpen ? ' open' : ''}`}
          role="presentation"
          onMouseDown={() => setDrawerOpen(false)}
        />

        {/* Sidebar / Mobile Drawer */}
        <aside
          ref={sidebarRef}
          id="admin-sidebar-drawer"
          className={`admin-ws__sidebar${drawerOpen ? ' open' : ''}`}
          aria-label="Administrator navigation"
          role={drawerOpen ? 'dialog' : undefined}
          aria-modal={drawerOpen ? 'true' : undefined}
        >
          <div className="admin-ws__brand-row">
            <BrandLogo onClick={(e) => confirmLeaveIfDirty(e, '/admin')} />
            <button
              ref={closeDrawerBtnRef}
              type="button"
              className="icon-close-btn admin-ws__drawer-close"
              aria-label="Close navigation menu"
              onClick={closeDrawer}
            >
              <IconClose size={20} />
            </button>
          </div>

          <nav className="admin-ws__nav" aria-label="Recruitment">
            <div className="admin-ws__group-label">Recruitment</div>

            <NavLink
              to="/admin"
              end
              className={() => `admin-ws__nav-item${isApplicationsActive ? ' active' : ''}`}
              aria-current={isApplicationsActive ? 'page' : undefined}
              onClick={(e) => confirmLeaveIfDirty(e, '/admin')}
            >
              <IconFile size={17} />
              <span>Applications</span>
            </NavLink>

            {showScrutiny && (
              <NavLink
                to="/admin/scrutiny"
                className={({ isActive }) => `admin-ws__nav-item${isActive ? ' active' : ''}`}
                onClick={(e) => confirmLeaveIfDirty(e, '/admin/scrutiny')}
              >
                <IconClipboardCheck size={17} />
                <span>Application scrutiny</span>
              </NavLink>
            )}

            <NavLink
              to="/admin/form"
              className={({ isActive }) => `admin-ws__nav-item${isActive ? ' active' : ''}`}
              onClick={(e) => confirmLeaveIfDirty(e, '/admin/form')}
            >
              <IconEdit size={16} />
              <span>Form settings</span>
            </NavLink>

            <NavLink
              to="/admin/users"
              className={({ isActive }) => `admin-ws__nav-item${isActive ? ' active' : ''}`}
              onClick={(e) => confirmLeaveIfDirty(e, '/admin/users')}
            >
              <IconUsers size={17} />
              <span>Users</span>
            </NavLink>

            <div className="admin-ws__group-label">Exports</div>

            <button
              ref={excelTriggerRef}
              type="button"
              className="admin-ws__nav-item"
              aria-haspopup="dialog"
              onClick={() => {
                setDrawerOpen(false);
                setExcelOpen(true);
              }}
            >
              <IconDownload size={16} />
              <span>Master Excel</span>
            </button>
          </nav>

          <div className="admin-ws__sidebar-bottom">
            <button
              ref={helpTriggerRef}
              type="button"
              className="admin-ws__nav-item"
              aria-haspopup="dialog"
              onClick={() => {
                setDrawerOpen(false);
                setHelpOpen(true);
              }}
            >
              <IconHelpCircle size={18} />
              <span>Need help?</span>
            </button>

            <hr className="admin-ws__sidebar-divider" />

            <div className="admin-ws__identity">
              <div className="admin-ws__identity-name">{me?.name || 'Administrator'}</div>
              <div className="admin-ws__identity-role">Administrator</div>
            </div>

            <button type="button" className="admin-ws__nav-item" onClick={handleSignOut}>
              <IconLogOut size={16} />
              <span>Sign out</span>
            </button>
          </div>
        </aside>

        {/* Main Column */}
        <div ref={bodyWrapRef} className="admin-ws__body">
          <header className="admin-ws__topbar">
            <BrandLogo onClick={(e) => confirmLeaveIfDirty(e, '/admin')} />
            <button
              ref={menuBtnRef}
              type="button"
              className="admin-ws__menu-btn"
              aria-expanded={drawerOpen}
              aria-controls="admin-sidebar-drawer"
              onClick={() => setDrawerOpen(true)}
            >
              <IconMenu size={18} />
              <span>Menu</span>
            </button>
          </header>

          <main className="admin-ws__main">
            <Outlet />
          </main>

          <AppFooter
            contactEmail={contactEmail}
            hideAdminLogin
            className="admin-ws__footer"
          />
        </div>

        <HelpDrawer
          open={helpOpen}
          onClose={() => setHelpOpen(false)}
          returnFocusRef={helpTriggerRef}
          fallbackFocusRef={menuBtnRef}
          contactEmail={contactEmail}
        />

        <MasterExcelDialog
          open={excelOpen}
          onClose={() => setExcelOpen(false)}
          returnFocusRef={excelTriggerRef}
          fallbackFocusRef={menuBtnRef}
        />
      </div>
    </AdminNavGuardContext.Provider>
  );
}
