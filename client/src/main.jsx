import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, NavLink, Outlet, useNavigate } from 'react-router-dom';
import './styles.css';
import Home from './Home.jsx';
import Apply from './Apply.jsx';
import Login from './admin/Login.jsx';
import Applications from './admin/Applications.jsx';
import ApplicationDetail from './admin/ApplicationDetail.jsx';
import FormSettings from './admin/FormSettings.jsx';
import Users from './admin/Users.jsx';
import { getToken, setToken, getStaff, dl } from './api.js';

const Brand = ({ sub }) => (
  <>
    <img className="logo" src="/logo.png" alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
    <div><h1>DES Pune University, Pune</h1><small>{sub}</small></div>
  </>);

// Three entrances: candidates (Application), Recruiter, Admin
function PublicLayout() {
  return (<><header className="top"><Brand sub="Faculty Recruitment Portal" />
    <nav><NavLink end to="/">Application</NavLink><NavLink to="/recruiter">Recruiter login</NavLink><NavLink to="/admin">Admin login</NavLink></nav></header><main><Outlet /></main></>);
}
// role = 'recruiter' | 'admin'. Each role only gets its own console.
function StaffLayout({ role }) {
  const nav = useNavigate(), me = getStaff();
  if (!getToken() || me?.role !== role) return <Navigate to={`/${role}/login`} replace />;
  const base = '/' + role;
  return (<><header className="top"><Brand sub={`${role === 'admin' ? 'Administration' : 'Recruiter console'}${me?.name ? ' · ' + me.name : ''}`} />
    <nav><NavLink end to={base}>Applications</NavLink>
      {role === 'admin' && <NavLink to="/admin/form">Form settings</NavLink>}
      {role === 'admin' && <NavLink to="/admin/users">Users</NavLink>}
      <a href={dl('/admin/master.xlsx')}>Master Excel</a>
      <button onClick={() => { setToken(null); nav(`/${role}/login`); }}>Sign out</button></nav></header><main><Outlet /></main></>);
}
const Staff = (role) => (<>
  <Route index element={<Applications base={'/' + role} />} /><Route path="applications/:id" element={<ApplicationDetail base={'/' + role} />} />
  {role === 'admin' && <><Route path="form" element={<FormSettings />} /><Route path="users" element={<Users />} /></>}</>);

createRoot(document.getElementById('root')).render(
  <BrowserRouter><Routes>
    <Route element={<PublicLayout />}>
      <Route path="/" element={<Home />} /><Route path="/apply" element={<Apply />} />
      <Route path="/recruiter/login" element={<Login portal="recruiter" />} /><Route path="/admin/login" element={<Login portal="admin" />} />
    </Route>
    <Route path="/recruiter" element={<StaffLayout role="recruiter" />}>{Staff('recruiter')}</Route>
    <Route path="/admin" element={<StaffLayout role="admin" />}>{Staff('admin')}</Route>
  </Routes></BrowserRouter>);
