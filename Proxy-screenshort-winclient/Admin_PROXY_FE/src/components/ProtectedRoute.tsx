import React, { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Alert, Box, Button, CircularProgress } from "@mui/material";
import axiosInstance from "../api/axios";
import { canAccessPage } from "../utils/roles";

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: string[];
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, allowedRoles }) => {
  const token = localStorage.getItem("token");
  const { pathname } = useLocation();
  const [attempt, setAttempt] = useState(0);
  const [verified, setVerified] = useState<{
    token: string; pathname: string; attempt: number; error?: string;
  } | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const controller = new AbortController();
    const isCurrent = () => active && localStorage.getItem("token") === token;

    const refresh = async () => {
      try {
        const response = await axiosInstance.get("/auth/me", {
          silentError: true,
          signal: controller.signal,
        });
        if (!isCurrent()) return;
        const { user, websites } = response.data.data ?? {};
        if (!user || typeof user.role !== "string" || !user.role
          || !Array.isArray(user.websites) || !Array.isArray(websites)) {
          throw new Error("Unable to verify account permissions.");
        }
        localStorage.setItem("role", user.role);
        localStorage.setItem("user", JSON.stringify(user));
        localStorage.setItem("assignedSite", JSON.stringify(user.websites));
        localStorage.setItem("allsite", JSON.stringify(websites));
        setVerified({ token, pathname, attempt });
      } catch (error: any) {
        if (!isCurrent()) return;
        if (error?.response?.status === 401) {
          for (const key of ["token", "role", "user", "assignedSite", "allsite"]) {
            localStorage.removeItem(key);
          }
        }
        setVerified({
          token, pathname, attempt,
          error: error?.response?.data?.message || error?.message || "Unable to verify account permissions.",
        });
      }
    };
    void refresh();
    return () => { active = false; controller.abort(); };
  }, [token, pathname, attempt]);

  const userRole = localStorage.getItem("role");

  if (!token) {
    return <Navigate to="/login" />;
  }

  if (!verified || verified.token !== token || verified.pathname !== pathname || verified.attempt !== attempt) {
    return <Box role="status" aria-label="Checking account permissions" sx={{ p: 3 }}><CircularProgress /></Box>;
  }

  if (verified.error) {
    return <Box sx={{ p: 3 }}>
      <Alert severity="error">{verified.error}</Alert>
      <Button onClick={() => setAttempt((value) => value + 1)}>Retry</Button>
    </Box>;
  }

  if (!userRole) return <Navigate to="/login" />;

  if (!canAccessPage(userRole, pathname)) return <Navigate to="/user-manage" replace />;

  if (allowedRoles && !allowedRoles.includes(userRole)) {
    return <Navigate to="/" />;
  }

  return <>{children}</>;
};

export default ProtectedRoute;
