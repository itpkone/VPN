import React, { useState, useEffect } from "react";
import { Box, TextField, Button, Typography, Menu, MenuItem } from "@mui/material";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { userLogin, saveLogin } from "../service/auth";
import logo from '../assets/logo.png';

const Login: React.FC = () => {
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) {
      navigate("/");
    }
  }, [navigate]);

  const handleLogin = async () => {
    setError("");
    if (!username) {
      setError(t('login.usernameRequired'));
      return;
    }
    if (!password) {
      setError(t('login.passwordRequired'));
      return;
    }
    try {
      const res = await userLogin({ username, password });
      if (!res?.data?.token) {
        setError(res?.message || t('login.loginFailed'));
        return;
      }
      await saveLogin(
        res.data.token,
        res.data.user.role,
        JSON.stringify(res.data.user),
        JSON.stringify(res.data.websites ?? {}),
        JSON.stringify(res.data.user.websites ?? null)
      );
      navigate("/");
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || t('login.loginFailed'));
    }
  };

  const handleLanguageClick = (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleLanguageClose = () => {
    setAnchorEl(null);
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
    <Box
      sx={{
        maxWidth: 440,
        mx: "auto",
        mt: 16,
        p: 4,
        border: "1px solid rgba(245, 166, 35, 0.12)",
        borderRadius: 4,
        boxShadow: "0 8px 32px rgba(0, 0, 0, 0.5)",
        backgroundColor: "#111118",
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3, mb: 2 }}>
        <Box component={"img"} src={logo} alt="PKONE" draggable={false} width={120} />
        <Typography variant="h4" sx={{ fontWeight: 'bold' }}>
          {t('login.title')}
        </Typography>
      </Box>

      {error && <Typography color="error">{error}</Typography>}
      <TextField
        label={t('login.username')}
        fullWidth
        margin="normal"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        required
      />
      <TextField
        label={t('login.password')}
        type="password"
        fullWidth
        margin="normal"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
        slotProps={{
          input: {
            type: showPassword ? "text" : "password",
            endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  edge="end"
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? <VisibilityOff /> : <Visibility />}
                </IconButton>
              </InputAdornment>
            ),
          },
        }}
      />
      <Button variant="contained" color="primary" fullWidth onClick={handleLogin} sx={{ mt: 2 }}>
        {t('login.loginButton')}
      </Button>

      {/* Language Toggle */}
      <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
        <Button
          variant="text"
          onClick={handleLanguageClick}
          startIcon={
            <Box
              component="img"
              src={getCurrentLanguageFlag()}
              sx={{ width: 20, height: 'auto', borderRadius: 0.5 }}
            />
          }
          sx={{ color: '#F5A623' }}
        >
          {getCurrentLanguageLabel()}
        </Button>
        <Menu
          anchorEl={anchorEl}
          open={Boolean(anchorEl)}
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
      </Box>
    </Box>
  );
};

export default Login;