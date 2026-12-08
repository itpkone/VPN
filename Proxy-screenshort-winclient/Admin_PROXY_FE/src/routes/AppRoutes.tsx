import React, { useLayoutEffect, useState } from "react";
import { MemoryRouter, Routes, Route, Navigate } from "react-router-dom";
import Login from "../pages/Login";
import Dashboard from "../pages/Dashboard";
import UserManagement from "../pages/UserManagement";
import ServerManagement from "../pages/ServerManagement";
import ServerDetail from "../pages/ServerDetail";
import GroupManagement from "../pages/GroupManagement";
import BlackListManagement from "../pages/DomainManagement";
import SettingManagement from "../pages/SettingManagement";
import WebsiteManagement from "../pages/WebsiteManagement";
import ProtectedRoute from "../components/ProtectedRoute";

const AppRoutes: React.FC = () => {
  const [initialRoute] = useState(() => {
    const { pathname, search, hash } = window.location;
    return pathname + search + hash;
  });

  useLayoutEffect(() => {
    if (initialRoute !== "/") window.history.replaceState(window.history.state, "", "/");
  }, [initialRoute]);

  return (
    <MemoryRouter initialEntries={[initialRoute]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        {/* Dashboard — lives at / and shows server status tiles first */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />
        {/* User Management — moved off / to /user-manage */}
        <Route
          path="/user-manage"
          element={
            <ProtectedRoute>
              <UserManagement key="users" accountType="user" />
            </ProtectedRoute>
          }
        />
        <Route path="/admin-manage" element={<ProtectedRoute><UserManagement key="admins" accountType="admin" /></ProtectedRoute>} />
        {/* Back-compat: old bookmarks to /users still land on UserManagement */}
        <Route
          path="/users"
          element={<Navigate to="/user-manage" replace />}
        />
        <Route
          path="/groups"
          element={
            <ProtectedRoute>
              <GroupManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="/servers"
          element={
            <ProtectedRoute allowedRoles={["dev"]}>
              <ServerManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="/servers/:id"
          element={
            <ProtectedRoute allowedRoles={["dev"]}>
              <ServerDetail />
            </ProtectedRoute>
          }
        />
        <Route
          path="/blocks"
          element={
            <ProtectedRoute>
              <BlackListManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute allowedRoles={["dev"]}>
              <SettingManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="/websites"
          element={
            <ProtectedRoute allowedRoles={["dev"]}>
              <WebsiteManagement />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/login" />} />
      </Routes>
    </MemoryRouter>
  );
};

export default AppRoutes;
