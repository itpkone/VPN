import { createTheme } from "@mui/material/styles";

const theme = createTheme({
  palette: {
    mode: "dark",
    primary: {
      main: "#FFB541",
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
      default: "#0B111B",
      paper: "#141E2D",
    },
    text: {
      primary: "#F1F5FC",
      secondary: "#A9B9CF",
    },
    error: {
      main: "#EF4444",
    },
    warning: {
      main: "#FFB541",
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
      color: "#F1F5FC",
      fontSize: "1.5rem",
    },
    h5: {
      fontWeight: 600,
      color: "#F1F5FC",
    },
    h6: {
      fontWeight: 600,
      color: "#F1F5FC",
    },
    body1: {
      color: "#F1F5FC",
    },
    body2: {
      color: "#A9B9CF",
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
          minHeight: 40,
          padding: "7px 16px",
          lineHeight: 1.5,
          "&.MuiButton-sizeSmall": { minHeight: 32, padding: "4px 10px" },
          "&.MuiButton-sizeLarge": { minHeight: 48, padding: "10px 20px" },
          fontWeight: 600,
        },
        containedPrimary: {
          "&.Mui-disabled": { background: "rgba(169, 185, 207, 0.12)", color: "#91A1B7" },
          background: "linear-gradient(135deg, #FFB541 0%, #D4891A 100%)",
          color: "#0A0A0F",
          boxShadow: "none",
          "&:hover": {
            background: "linear-gradient(135deg, #FFBF4A 0%, #FFB541 100%)",
            boxShadow: "0 6px 20px rgba(245, 166, 35, 0.4)",
          },
        },
        outlinedPrimary: {
          borderColor: "rgba(245, 166, 35, 0.35)",
          color: "#FFB541",
          "&:hover": {
            borderColor: "#FFB541",
            backgroundColor: "rgba(245, 166, 35, 0.06)",
          },
        },
        outlinedSecondary: {
          borderColor: "rgba(138, 138, 154, 0.25)",
          color: "#A9B9CF",
          "&:hover": {
            borderColor: "rgba(245, 166, 35, 0.3)",
            color: "#FFB541",
            backgroundColor: "rgba(245, 166, 35, 0.04)",
          },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
          backgroundColor: "#141E2D",
          border: "1px solid rgba(163, 187, 220, 0.14)",
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          backgroundColor: "#141E2D",
          border: "1px solid rgba(163, 187, 220, 0.14)",
          borderRadius: 16,
        },
      },
    },
    MuiTableContainer: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          border: "1px solid rgba(163, 187, 220, 0.14)",
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        head: {
          backgroundColor: "#192638",
          color: "#A9B9CF",
          fontWeight: 600,
          fontSize: "0.78rem",
          textTransform: "uppercase",
          letterSpacing: "0.06em",
          borderBottom: "1px solid rgba(245, 166, 35, 0.08)",
        },
        body: {
          color: "#F1F5FC",
          borderBottom: "1px solid rgba(163, 187, 220, 0.10)",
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
          color: "#A9B9CF",
          borderRadius: 8,
          "&.Mui-selected": {
            background: "linear-gradient(135deg, #FFB541 0%, #D4891A 100%)",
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
              borderColor: "#FFB541",
            },
          },
          "& .MuiInputLabel-root.Mui-focused": {
            color: "#FFB541",
          },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          backgroundColor: "#141E2D",
          border: "1px solid rgba(245, 166, 35, 0.1)",
          borderRadius: 16,
          boxShadow: "0 24px 48px rgba(0, 0, 0, 0.5)",
        },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: {
          backgroundColor: "#101927",
          borderRight: "1px solid rgba(163, 187, 220, 0.14)",
        },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          margin: "3px 10px",
          color: "#BBC9DD",
          "& .MuiListItemText-primary": { fontSize: "0.92rem", fontWeight: 500 },
          "&:hover": {
            backgroundColor: "rgba(245, 166, 35, 0.06)",
          },
          "&.Mui-selected": {
            color: "#FFBF59",
            boxShadow: "inset 3px 0 #FFB541",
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
            color: "#FFB541",
            "& + .MuiSwitch-track": {
              backgroundColor: "#FFB541",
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
          backgroundColor: "#141E2D",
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
          color: "#A9B9CF",
          "&:hover": {
            backgroundColor: "rgba(245, 166, 35, 0.06)",
            color: "#FFB541",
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
            color: "#FFB541",
          },
        },
      },
    },
    MuiSelect: {
      styleOverrides: {
        icon: {
          color: "#A9B9CF",
        },
      },
    },
  },
});

export default theme;
