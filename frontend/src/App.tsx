import { BrowserRouter, Route, Routes } from "react-router-dom";
import AdminPage from "./pages/AdminPage";
import CajaPage from "./pages/CajaPage";
import Home from "./pages/Home";
import OwnerPage from "./pages/OwnerPage";
import QrPage from "./pages/QrPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/qr/:publicId" element={<QrPage />} />
        <Route path="/caja/:token" element={<CajaPage />} />
        <Route path="/dueno/:token" element={<OwnerPage />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}
