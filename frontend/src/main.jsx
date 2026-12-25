import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import './styles.css';
import Home from './Home.jsx';
import Apply from './Apply.jsx';
import Login from './admin/Login.jsx';
import Applications from './admin/Applications.jsx';
import ApplicationDetail from './admin/ApplicationDetail.jsx';
import FormSettings from './admin/FormSettings.jsx';
import Users from './admin/Users.jsx';
import Scrutiny from './admin/Scrutiny.jsx';
import ScrutinyReasonsPage from './admin/ScrutinyReasonsPage.jsx';
import AdminWorkspace from './admin/AdminWorkspace.jsx';
import AppHeader from './components/AppHeader.jsx';
import AppFooter from './components/AppFooter.jsx';
import HelpDrawer from './components/HelpDrawer.jsx';
import { IconDownload, IconLogOut } from './components/Icons.jsx';
import { api, getCand, getToken, setToken, getStaff, downloadAdminFile } from './api.js';

function useSupportEmail() {
  const [email, setEmail] = useState('');
  useEffect(() => {
    api('/catalog')
      .then((c) => {
        if (c?.contactEmail) setEmail(c.contactEmail);
      })
      .catch(() => {});
  }, []);
  return email;
}

function PublicLayout({ contactEmail }) {
  const [helpOpen, setHelpOpen] = useState(false);
  const helpBtnRef = useRef(null);
  const { pathname } = useLocation();
  const isAuthScreen =
    pathname === '/recruiter/login' ||
    pathname === '/admin/login' ||
    (pathname === '/' && !getCand().token);

  return (
    <div className="app-shell">
      <AppHeader
        logoTo="/"
        onOpenHelp={() => setHelpOpen(true)}
        helpButtonRef={helpBtnRef}
      />
      <main className={`app-main${isAuthScreen ? ' app-main--auth' : ''}`}>
        <Outlet />
      </main>
      <AppFooter contactEmail={contactEmail} />
      <HelpDrawer
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        returnFocusRef={helpBtnRef}
        contactEmail={contactEmail}
      />
    </div>
  );
}

function StaffLayout({ role, contactEmail }) {
  const nav = useNavigate();
  const me = getStaff();
  const [helpOpen, setHelpOpen] = useState(false);
  const helpBtnRef = useRef(null);

  if (!getToken() || me?.role !== role) {
    return <Navigate to={`/${role}/login`} replace />;
  }

  const base = '/' + role;
  const navLinks = (
    <>
      <NavLink
        end
        to={base}
        className={({ isActive }) => `header-nav-link${isActive ? ' active' : ''}`}
      >
        Applications
      </NavLink>
      {role === 'admin' && (
        <>
          <NavLink
            to="/admin/form"
            className={({ isActive }) => `header-nav-link${isActive ? ' active' : ''}`}
          >
            Form settings
          </NavLink>
          <NavLink
            to="/admin/users"
            className={({ isActive }) => `header-nav-link${isActive ? ' active' : ''}`}
          >
            Users
          </NavLink>
        </>
      )}
      <button
        type="button"
        className="header-nav-link"
        onClick={() => downloadAdminFile('/admin/master.xlsx', 'applications.xlsx')}
      >
        <IconDownload size={15} />
        <span>Master Excel</span>
      </button>
      <button
        type="button"
        className="header-nav-link"
        onClick={() => {
          setToken(null);
          nav(`/${role}/login`);
        }}
      >
        <IconLogOut size={15} />
        <span>Sign out</span>
      </button>
    </>
  );

  return (
    <div className="app-shell">
      <AppHeader
        logoTo={base}
        onOpenHelp={() => setHelpOpen(true)}
        helpButtonRef={helpBtnRef}
        staffNav={navLinks}
        staffName={me?.name || (role === 'admin' ? 'Administrator' : 'Recruiter')}
      />
      <main className="app-main">
        <Outlet />
      </main>
      <AppFooter contactEmail={contactEmail} />
      <HelpDrawer
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        returnFocusRef={helpBtnRef}
        contactEmail={contactEmail}
      />
    </div>
  );
}

function AdminGuard({ contactEmail }) {
  const me = getStaff();
  if (!getToken() || me?.role !== 'admin') {
    return <Navigate to="/admin/login" replace />;
  }
  return <AdminWorkspace contactEmail={contactEmail} showScrutiny />;
}

const StaffRoutes = (role) => (
  <>
    <Route index element={<Applications base={'/' + role} adminLayout={role === 'admin'} />} />
    <Route path="applications/:id" element={<ApplicationDetail base={'/' + role} />} />
    {role === 'admin' && (
      <>
        <Route path="scrutiny" element={<Scrutiny />} />
        <Route path="scrutiny/applications/:id" element={<ScrutinyReasonsPage mode="application" />} />
        <Route path="scrutiny/row/:rowNumber" element={<ScrutinyReasonsPage mode="row" />} />
        <Route path="form" element={<FormSettings />} />
        <Route path="users" element={<Users />} />
      </>
    )}
  </>
);

function App() {
  const contactEmail = useSupportEmail();
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<PublicLayout contactEmail={contactEmail} />}>
          <Route path="/" element={<Home />} />
          <Route path="/apply" element={<Apply />} />
          <Route path="/recruiter/login" element={<Login portal="recruiter" />} />
          <Route path="/admin/login" element={<Login portal="admin" />} />
        </Route>
        <Route path="/recruiter" element={<StaffLayout role="recruiter" contactEmail={contactEmail} />}>
          {StaffRoutes('recruiter')}
        </Route>
        <Route path="/admin" element={<AdminGuard contactEmail={contactEmail} />}>
          {StaffRoutes('admin')}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(<App />);
