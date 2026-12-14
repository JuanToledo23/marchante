import { BrowserRouter, Route, Routes } from "react-router-dom";
import AdminPage from "./pages/AdminPage";
import CajaPage from "./pages/CajaPage";
import EntrarPage from "./pages/EntrarPage";
import Home from "./pages/Home";
import OwnerPage from "./pages/OwnerPage";
import PosterPage from "./pages/PosterPage";
import PrivacyPage from "./pages/PrivacyPage";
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
        <Route path="/entrar" element={<EntrarPage />} />
        <Route path="/mi-puesto/:publicId" element={<OwnerPage session />} />
        <Route path="/cartel/:publicId" element={<PosterPage />} />
        <Route path="/privacidad" element={<PrivacyPage />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}
