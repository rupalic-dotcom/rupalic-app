import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { getStaff, getToken, setToken } from '../api.js';
import AppFooter from '../components/AppFooter.jsx';
import HelpDrawer from '../components/HelpDrawer.jsx';
import MasterExcelDialog from './MasterExcelDialog.jsx';
import ConsolidatedReportDialog from './ConsolidatedReportDialog.jsx';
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

const SIDEBAR_STORAGE_KEY = 'despu_admin_sidebar_collapsed';

const AdminNavGuardContext = createContext({
  setDirtyGuard: () => {},
});

const EMPTY_SCRUTINY_FILTERS = {
  q: '',
  school: '',
  department: '',
  post: '',
  category: '',
  ugcStatus: '',
  aicteStatus: '',
  previewStatus: '',
  diffOnly: false,
  reviewOnly: false,
};

const ScrutinyBatchContext = createContext({
  batch: null,
  setBatch: () => {},
  fileName: '',
  setFileName: () => {},
  cutoffDate: '',
  setCutoffDate: () => {},
  filters: EMPTY_SCRUTINY_FILTERS,
  setFilters: () => {},
  page: 1,
  setPage: () => {},
  resetBatch: () => {},
});

export function useScrutinyBatch() {
  return useContext(ScrutinyBatchContext);
}

export { EMPTY_SCRUTINY_FILTERS };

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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [helpOpen, setHelpOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [dirtyGuard, setDirtyGuard] = useState(false);

  // In-memory scrutiny preview state (never persisted to localStorage)
  const [scrutinyBatch, setScrutinyBatch] = useState(null);
  const [scrutinyFileName, setScrutinyFileName] = useState('');
  const [scrutinyCutoffDate, setScrutinyCutoffDate] = useState('');
  const [scrutinyFilters, setScrutinyFilters] = useState(EMPTY_SCRUTINY_FILTERS);
  const [scrutinyPage, setScrutinyPage] = useState(1);

  const resetScrutinyBatch = useCallback(() => {
    setScrutinyBatch(null);
    setScrutinyFileName('');
    setScrutinyCutoffDate('');
    setScrutinyFilters(EMPTY_SCRUTINY_FILTERS);
    setScrutinyPage(1);
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* ignore storage restrictions */
      }
      return next;
    });
  }, []);

  const sidebarRef = useRef(null);
  const menuBtnRef = useRef(null);
  const closeDrawerBtnRef = useRef(null);
  const bodyWrapRef = useRef(null);
  const excelTriggerRef = useRef(null);
  const reportTriggerRef = useRef(null);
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
  const isScrutinyActive =
    pathname === '/admin/scrutiny' || pathname.startsWith('/admin/scrutiny/');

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
    resetScrutinyBatch();
    closeDrawer();
    setToken(null);
    nav('/admin/login');
  };

  return (
    <AdminNavGuardContext.Provider value={{ setDirtyGuard }}>
      <ScrutinyBatchContext.Provider
        value={{
          batch: scrutinyBatch,
          setBatch: setScrutinyBatch,
          fileName: scrutinyFileName,
          setFileName: setScrutinyFileName,
          cutoffDate: scrutinyCutoffDate,
          setCutoffDate: setScrutinyCutoffDate,
          filters: scrutinyFilters,
          setFilters: setScrutinyFilters,
          page: scrutinyPage,
          setPage: setScrutinyPage,
          resetBatch: resetScrutinyBatch,
        }}
      >
      <div className={`admin-ws${sidebarCollapsed ? ' admin-ws--collapsed' : ''}`}>
        {/* Mobile backdrop */}
        <div
          className={`admin-ws__backdrop${drawerOpen ? ' open' : ''}`}
          role="presentation"
          onMouseDown={() => setDrawerOpen(false)}
        />

        {/* Collapsible Sidebar Shell with vertically centered hamburger toggle */}
        <div className={`admin-ws__sidebar-shell${sidebarCollapsed ? ' is-collapsed' : ''}`}>
          {/* Sidebar / Mobile Drawer */}
          <aside
            ref={sidebarRef}
            id="admin-sidebar-drawer"
            className={`admin-ws__sidebar${drawerOpen ? ' open' : ''}${sidebarCollapsed ? ' is-collapsed' : ''}`}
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
                  className={() => `admin-ws__nav-item${isScrutinyActive ? ' active' : ''}`}
                  aria-current={isScrutinyActive ? 'page' : undefined}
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
                ref={reportTriggerRef}
                type="button"
                className="admin-ws__nav-item"
                aria-haspopup="dialog"
                onClick={() => {
                  setDrawerOpen(false);
                  setReportOpen(true);
                }}
              >
                <IconDownload size={16} />
                <span>Consolidated Report</span>
              </button>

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

          {/* Desktop sliding hamburger handle centered vertically on sidebar edge */}
          <button
            type="button"
            className="admin-ws__edge-toggle scrutiny-no-print"
            aria-expanded={!sidebarCollapsed}
            aria-controls="admin-sidebar-drawer"
            aria-label={sidebarCollapsed ? 'Open navigation sidebar' : 'Collapse navigation sidebar'}
            title={sidebarCollapsed ? 'Open sidebar' : 'Collapse sidebar'}
            onClick={toggleSidebarCollapsed}
          >
            <IconMenu size={16} />
          </button>
        </div>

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

        <ConsolidatedReportDialog
          open={reportOpen}
          onClose={() => setReportOpen(false)}
          returnFocusRef={reportTriggerRef}
          fallbackFocusRef={menuBtnRef}
        />
      </div>
      </ScrutinyBatchContext.Provider>
    </AdminNavGuardContext.Provider>
  );
}
