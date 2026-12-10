import React from "react";
import {
  Box, Drawer, List, ListItem, ListItemButton, ListItemText, IconButton,
  Button, Menu, MenuItem, Divider
} from "@mui/material";
import MenuIcon from "@mui/icons-material/Menu";
import GroupIcon from '@mui/icons-material/Group';
import LogoutIcon from '@mui/icons-material/Logout';
import StorageIcon from '@mui/icons-material/Storage';
import GroupWorkIcon from "@mui/icons-material/GroupWork";
import BlockIcon from '@mui/icons-material/Block';
import SettingsIcon from '@mui/icons-material/Settings';
import DashboardIcon from '@mui/icons-material/Dashboard';
import LanguageIcon from '@mui/icons-material/Language';
import { useNavigate, useLocation, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import logo from '../assets/logo.png';

interface SidebarProps {
  open: boolean;
  setOpen: (open: boolean) => void;
}

const drawerWidth = 240;
const collapsedWidth = 56; // 40px toggle with 8px on either side

const Sidebar: React.FC<SidebarProps> = ({ open, setOpen }) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { t, i18n } = useTranslation();
  const userRole = localStorage.getItem("role");
  const [languageAnchorEl, setLanguageAnchorEl] = React.useState<null | HTMLElement>(null);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("role");
    localStorage.removeItem("user");
    localStorage.removeItem("webList");
    navigate("/login");
  };

  const handleLanguageClick = (event: React.MouseEvent<HTMLElement>) => {
    setLanguageAnchorEl(event.currentTarget);
  };

  const handleLanguageClose = () => {
    setLanguageAnchorEl(null);
  };

  const changeLanguage = (lng: string) => {
    i18n.changeLanguage(lng);
    handleLanguageClose();
  };

  const getCurrentLanguageLabel = () => {
    const lng = i18n.language;
    if (lng === 'th') return t('common.thai');
    if (lng === 'en') return t('common.english');
    if (lng === 'zh') return t('common.chinese');
    return t('common.indonesian');
  };

  const getCurrentLanguageFlag = () => {
    const lng = i18n.language;
    if (lng === 'th') return 'https://flagcdn.com/w20/th.png';
    if (lng === 'en') return 'https://flagcdn.com/w20/gb.png';
    if (lng === 'zh') return 'https://flagcdn.com/w20/cn.png';
    return 'https://flagcdn.com/w20/id.png';
  };

  const languages = [
    { code: 'id', label: t('common.indonesian'), flag: 'https://flagcdn.com/w20/id.png' },
    { code: 'en', label: t('common.english'), flag: 'https://flagcdn.com/w20/gb.png' },
    { code: 'th', label: t('common.thai'), flag: 'https://flagcdn.com/w20/th.png' },
    { code: 'zh', label: t('common.chinese'), flag: 'https://flagcdn.com/w20/cn.png' },
  ];

  return (
    <>
      {/* Small toggle button when collapsed */}
      {!open && (
        <IconButton
          aria-label="Open navigation"
          onClick={() => setOpen(true)}
          sx={{
            position: "fixed",
            top: 16,
            left: 8,
            width: 40,
            height: 40,
            zIndex: (theme) => theme.zIndex.drawer,
            bgcolor: "background.paper",
            boxShadow: 3
          }}
        >
          <MenuIcon />
        </IconButton>
      )}

      <Drawer
        variant="persistent"
        open={open}
        sx={{
          width: open ? drawerWidth : collapsedWidth,
          flexShrink: 0,
          transition: "width 0.3s",
          "& .MuiDrawer-paper": {
            width: drawerWidth,
            boxSizing: "border-box",
          },
        }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", height: "100%" }}>
          <Box sx={{ p: 2, display: "flex", alignItems: "center" }}>
            <IconButton aria-label="Collapse navigation" onClick={() => setOpen(!open)}><MenuIcon /></IconButton>
            {open && (
              <Link to="/" style={{ textDecoration: "none" }}>
                <Box
                  sx={{ ml: 2, cursor: "pointer" }}
                  component="img"
                  src={logo}
                  alt="PKONE"
                  width={120}
                  draggable={false}
                />
              </Link>
            )}
          </Box>
          <List sx={{ flexGrow: 1, borderTop: 1, borderColor: "divider", pt: 2 }}>
            {userRole !== 'it-hardware' && (
            <ListItem disablePadding>
              <ListItemButton selected={pathname === "/"} onClick={() => navigate("/")}>
                <DashboardIcon sx={{ mr: 2 }} />
                <ListItemText primary={t('sidebar.dashboard')} />
              </ListItemButton>
            </ListItem>
            )}
            <ListItem disablePadding>
              <ListItemButton selected={pathname === "/user-manage"} onClick={() => navigate("/user-manage")}>
                <GroupIcon sx={{ mr: 2 }} />
                <ListItemText primary={t('sidebar.userManagement')} />
              </ListItemButton>
            </ListItem>
            {/* Group / Admin / Blacklist: all backend roles (BE enforces scope,
                rank & read-only). Website / Server / Settings: dev only. */}
            <ListItem disablePadding>
              <ListItemButton selected={pathname === "/groups"} onClick={() => navigate("/groups")}>
                <GroupWorkIcon sx={{ mr: 2 }} />
                <ListItemText primary={t('sidebar.groupManagement')} />
              </ListItemButton>
            </ListItem>
            {userRole === 'dev' && (
              <ListItem disablePadding>
                <ListItemButton selected={pathname === "/websites"} onClick={() => navigate("/websites")}>
                  <LanguageIcon sx={{ mr: 2 }} />
                  <ListItemText primary={t('sidebar.websiteManagement')} />
                </ListItemButton>
              </ListItem>
            )}
            {userRole === 'dev' && (
              <ListItem disablePadding>
                <ListItemButton selected={pathname === "/servers"} onClick={() => navigate("/servers")}>
                  <StorageIcon sx={{ mr: 2 }} />
                  <ListItemText primary={t('sidebar.serverManagement')} />
                </ListItemButton>
              </ListItem>
            )}
            {/* Admin Management menu hidden per request. Route /admins still works by URL. */}
            {userRole !== 'it-hardware' && (
            <ListItem disablePadding>
              <ListItemButton selected={pathname === "/blocks"} onClick={() => navigate("/blocks")}>
                <BlockIcon sx={{ mr: 2 }} />
                <ListItemText primary={t('sidebar.blacklistManagement')} />
              </ListItemButton>
            </ListItem>
            )}
            {userRole === 'dev' && (
              <ListItem disablePadding>
                <ListItemButton selected={pathname === "/settings"} onClick={() => navigate("/settings")}>
                  <SettingsIcon sx={{ mr: 2 }} />
                  <ListItemText primary={t('sidebar.settingManagement')} />
                </ListItemButton>
              </ListItem>
            )}
            <ListItem disablePadding>
              <ListItemButton selected={pathname === "/admin-manage"} onClick={() => navigate("/admin-manage")}>
                <GroupIcon sx={{ mr: 2 }} />
                <ListItemText primary={t('sidebar.adminManagement')} />
              </ListItemButton>
            </ListItem>
          </List>
          <Divider />
          <Box sx={{ p: 2 }}>
            <Button
              variant="outlined"
              fullWidth
              onClick={handleLanguageClick}
              startIcon={
                <Box
                  component="img"
                  src={getCurrentLanguageFlag()}
                  sx={{ width: 20, height: 'auto', borderRadius: 0.5 }}
                />
              }
              sx={{ mb: 1 }}
            >
              {getCurrentLanguageLabel()}
            </Button>
            <Menu
              anchorEl={languageAnchorEl}
              open={Boolean(languageAnchorEl)}
              onClose={handleLanguageClose}
            >
              {languages.map((lang) => (
                <MenuItem key={lang.code} onClick={() => changeLanguage(lang.code)}>
                  <Box
                    component="img"
                    src={lang.flag}
                    sx={{ width: 20, height: 'auto', borderRadius: 0.5, mr: 1.5 }}
                  />
                  {lang.label}
                </MenuItem>
              ))}
            </Menu>
            <Button variant="outlined" color="secondary" fullWidth onClick={handleLogout}>
              <LogoutIcon sx={{ mr: 1 }} />
              {t('sidebar.logout')}
            </Button>
          </Box>
        </Box>
      </Drawer>
    </>
  );
};

export default Sidebar;
