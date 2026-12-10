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
  const [submitting, setSubmitting] = useState(false);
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
    if (submitting) return;
    setError("");
    if (!username) {
      setError(t('login.usernameRequired'));
      return;
    }
    if (!password) {
      setError(t('login.passwordRequired'));
      return;
    }
    setSubmitting(true);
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
    } finally {
      setSubmitting(false);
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
      component="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void handleLogin();
      }}
      sx={{
        maxWidth: 440,
        mx: "auto",
        mt: { xs: 5, sm: "12vh" },
        p: { xs: 2.5, sm: 4 },
        border: "1px solid rgba(245, 166, 35, 0.12)",
        borderRadius: "20px",
        boxShadow: "0 24px 70px rgba(0, 0, 0, 0.32)",
        backgroundColor: "#141E2D",
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', flexDirection: 'column', gap: 2, mb: 3 }}>
        <Box component={"img"} src={logo} alt="PKONE" draggable={false} width={144} />
        <Typography variant="h4" sx={{ fontWeight: 'bold' }}>
          {t('login.title')}
        </Typography>
      </Box>

      {error && <Typography color="error">{error}</Typography>}
      <TextField
        label={t('login.username')}
        fullWidth
        margin="normal"
        autoComplete="username"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        required
      />
      <TextField
        label={t('login.password')}
        type="password"
        fullWidth
        margin="normal"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
        slotProps={{
          input: {
            type: showPassword ? "text" : "password",
            endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  type="button"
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
      <Button variant="contained" color="primary" fullWidth type="submit" disabled={submitting} sx={{ mt: 2 }}>
        {t('login.loginButton')}
      </Button>

      {/* Language Toggle */}
      <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
        <Button
          type="button"
          variant="text"
          onClick={handleLanguageClick}
          startIcon={
            <Box
              component="img"
              src={getCurrentLanguageFlag()}
              sx={{ width: 20, height: 'auto', borderRadius: 0.5 }}
            />
          }
          sx={{ color: '#FFB541' }}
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