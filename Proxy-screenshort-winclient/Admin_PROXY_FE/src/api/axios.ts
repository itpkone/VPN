import axios, { type AxiosInstance } from "axios";
import Swal from "sweetalert2";
import { Endpoint } from "../configs/url.config"

declare module "axios" {
  export interface AxiosRequestConfig {
    silentError?: boolean;
  }
}

export interface ApiResponse {
  status?: string,
  data?: any,
  message: string;
}

const axiosInstance: AxiosInstance = axios.create({
  baseURL: Endpoint,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 15000,
});

axiosInstance.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem("token");
    if (token) {
      config.headers["Authorization"] = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

axiosInstance.interceptors.response.use(
  (response) => response,
  async (error) => {
    const silentError = error.config?.silentError;
    if (silentError) return Promise.reject(error);

    if (error.response) {
      const { status } = error.response;

      const data: ApiResponse = error.response.data

      Swal.fire({
        icon: "error",
        confirmButtonText: "Confirm",
        title: data.message,
        text: data.message,
      });
      if (status === 401) {
        localStorage.clear();
        setTimeout(() => window.location.replace("/login"), 2000);
      }
    } else {
      Swal.fire({
        icon: "error",
        confirmButtonText: "Confirm",
        title: error.message,
        text: "ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้ โปรดตรวจสอบการเชื่อมต่อและลองอีกครั้ง",
      });
    }
    return Promise.reject(error);
  }
);

export default axiosInstance;
