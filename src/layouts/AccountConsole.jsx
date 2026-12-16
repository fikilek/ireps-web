import { matchPath, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { GeoProvider } from "../context/GeoContext.jsx";
import { WarehouseProvider } from "../context/WarehouseContext.jsx";
import { talkToUsBase, enquiryRegisterPath } from "../pages/registries/talkToUsNavigation";
import ConsoleLayout from "./ConsoleLayout";
import SalesConsole from "./SalesConsole";

export default function AccountConsole() {
  const { uid, role } = useAuth();
  const { pathname } = useLocation();

  if (role === "SALES") {
    if (pathname === "/" || pathname === "/dashboard") {
      return <Navigate to={enquiryRegisterPath} replace />;
    }
    if (!["/access-denied", "/profile"].includes(pathname) && !matchPath(`${talkToUsBase}/:view?`, pathname)) {
      return <Navigate to="/access-denied" replace />;
    }
    return <SalesConsole key={uid} />;
  }

  return (
    <GeoProvider>
      <WarehouseProvider>
        <ConsoleLayout />
      </WarehouseProvider>
    </GeoProvider>
  );
}
