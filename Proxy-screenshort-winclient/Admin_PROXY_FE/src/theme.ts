import { createTheme } from "@mui/material/styles";

const theme = createTheme({
  palette: {
    mode: "dark",
    primary: {
      main: "#F5A623",
      light: "#FFBF4A",
      dark: "#D4891A",
      contrastText: "#0A0A0F",
    },
    secondary: {
      main: "#F5960A",
      light: "#FFB347",
      dark: "#CC7A00",
    },
    background: {
      default: "#09090F",
      paper: "#111118",
    },
    text: {
      primary: "#F0ECE5",
      secondary: "#8A8A9A",
    },
    error: {
      main: "#EF4444",
    },
    warning: {
      main: "#F5A623",
    },
    success: {
      main: "#22C55E",
    },
    divider: "rgba(245, 166, 35, 0.08)",
  },
  shape: {
    borderRadius: 12,
  },
  typography: {
    fontFamily: "'Inter', 'Roboto', -apple-system, sans-serif",
    h4: {
      fontWeight: 700,
      color: "#F0ECE5",
      fontSize: "1.5rem",
    },
    h5: {
      fontWeight: 600,
      color: "#F0ECE5",
    },
    h6: {
      fontWeight: 600,
      color: "#F0ECE5",
    },
    body1: {
      color: "#F0ECE5",
    },
    body2: {
      color: "#8A8A9A",
    },
    button: {
      textTransform: "none",
      fontWeight: 600,
    },
  },
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          padding: "8px 20px",
          fontWeight: 600,
        },
        containedPrimary: {
          background: "linear-gradient(135deg, #F5A623 0%, #D4891A 100%)",
          color: "#0A0A0F",
          boxShadow: "0 4px 14px rgba(245, 166, 35, 0.3)",
          "&:hover": {
            background: "linear-gradient(135deg, #FFBF4A 0%, #F5A623 100%)",
            boxShadow: "0 6px 20px rgba(245, 166, 35, 0.4)",
          },
        },
        outlinedPrimary: {
          borderColor: "rgba(245, 166, 35, 0.35)",
          color: "#F5A623",
          "&:hover": {
            borderColor: "#F5A623",
            backgroundColor: "rgba(245, 166, 35, 0.06)",
          },
        },
        outlinedSecondary: {
          borderColor: "rgba(138, 138, 154, 0.25)",
          color: "#8A8A9A",
          "&:hover": {
            borderColor: "rgba(245, 166, 35, 0.3)",
            color: "#F5A623",
            backgroundColor: "rgba(245, 166, 35, 0.04)",
          },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
          backgroundColor: "#111118",
          border: "1px solid rgba(245, 166, 35, 0.06)",
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          backgroundColor: "#111118",
          border: "1px solid rgba(245, 166, 35, 0.06)",
          borderRadius: 16,
        },
      },
    },
    MuiTableContainer: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          border: "1px solid rgba(245, 166, 35, 0.06)",
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        head: {
          backgroundColor: "#0D0D14",
          color: "#8A8A9A",
          fontWeight: 600,
          fontSize: "0.78rem",
          textTransform: "uppercase",
          letterSpacing: "0.06em",
          borderBottom: "1px solid rgba(245, 166, 35, 0.08)",
        },
        body: {
          color: "#F0ECE5",
          borderBottom: "1px solid rgba(245, 166, 35, 0.04)",
        },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          "&:hover": {
            backgroundColor: "rgba(245, 166, 35, 0.03) !important",
          },
        },
      },
    },
    MuiPaginationItem: {
      styleOverrides: {
        root: {
          color: "#8A8A9A",
          borderRadius: 8,
          "&.Mui-selected": {
            background: "linear-gradient(135deg, #F5A623 0%, #D4891A 100%)",
            color: "#0A0A0F",
            fontWeight: 700,
          },
        },
      },
    },
    MuiTextField: {
      styleOverrides: {
        root: {
          "& .MuiOutlinedInput-root": {
            borderRadius: 10,
            "& fieldset": {
              borderColor: "rgba(138, 138, 154, 0.15)",
            },
            "&:hover fieldset": {
              borderColor: "rgba(245, 166, 35, 0.35)",
            },
            "&.Mui-focused fieldset": {
              borderColor: "#F5A623",
            },
          },
          "& .MuiInputLabel-root.Mui-focused": {
            color: "#F5A623",
          },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          backgroundColor: "#111118",
          border: "1px solid rgba(245, 166, 35, 0.1)",
          borderRadius: 16,
          boxShadow: "0 24px 48px rgba(0, 0, 0, 0.5)",
        },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: {
          backgroundColor: "#0C0C12",
          borderRight: "1px solid rgba(245, 166, 35, 0.06)",
        },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          margin: "2px 8px",
          "&:hover": {
            backgroundColor: "rgba(245, 166, 35, 0.06)",
          },
          "&.Mui-selected": {
            backgroundColor: "rgba(245, 166, 35, 0.1)",
            "&:hover": {
              backgroundColor: "rgba(245, 166, 35, 0.14)",
            },
          },
        },
      },
    },
    MuiSwitch: {
      styleOverrides: {
        switchBase: {
          "&.Mui-checked": {
            color: "#F5A623",
            "& + .MuiSwitch-track": {
              backgroundColor: "#F5A623",
            },
          },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 8,
        },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          backgroundColor: "#111118",
          border: "1px solid rgba(245, 166, 35, 0.1)",
          borderRadius: 12,
          boxShadow: "0 12px 36px rgba(0, 0, 0, 0.5)",
        },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          margin: "2px 6px",
          "&:hover": {
            backgroundColor: "rgba(245, 166, 35, 0.06)",
          },
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          color: "#8A8A9A",
          "&:hover": {
            backgroundColor: "rgba(245, 166, 35, 0.06)",
            color: "#F5A623",
          },
        },
      },
    },
    MuiDivider: {
      styleOverrides: {
        root: {
          borderColor: "rgba(245, 166, 35, 0.06)",
        },
      },
    },
    MuiCheckbox: {
      styleOverrides: {
        root: {
          color: "rgba(138, 138, 154, 0.4)",
          "&.Mui-checked": {
            color: "#F5A623",
          },
        },
      },
    },
    MuiSelect: {
      styleOverrides: {
        icon: {
          color: "#8A8A9A",
        },
      },
    },
  },
});

export default theme;
