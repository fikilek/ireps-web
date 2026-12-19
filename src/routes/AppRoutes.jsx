import TrnBgoSourcePage from "../pages/operations/TrnBgoSourcePage";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { SalesProfile } from "../layouts/SalesConsole";

import ProtectedRoute from "../auth/ProtectedRoute";
import RoleRoute from "../auth/RoleRoute";
import AccountConsole from "../layouts/AccountConsole";

import AccessDeniedPage from "../pages/AccessDeniedPage";
import ComingSoonPage from "../pages/ComingSoonPage";
import DashboardPage from "../pages/DashboardPage";
import ProjectPopulationDashboardPage from "../pages/dashboard/ProjectPopulationDashboardPage";
import MetersRegistryDashboardPage from "../pages/dashboard/MetersRegistryDashboardPage";
import TrnRegistryDashboardPage from "../pages/dashboard/TrnRegistryDashboardPage";
import ActivityReportDashboardPage from "../pages/dashboard/ActivityReportDashboardPage";
import AnomaliesDashboardPage from "../pages/dashboard/AnomaliesDashboardPage";
import CustomerCategoriesDashboardPage from "../pages/dashboard/CustomerCategoriesDashboardPage";
import CustomerCategoryDashboardPage from "../pages/dashboard/CustomerCategoryDashboardPage";
import LoginPage from "../pages/LoginPage";
import { firebaseProjectId } from "../firebase";
import OfficeChangePassword from "../pages/OfficeChangePassword";
import PendingApprovalPage from "../pages/PendingApprovalPage";

import RegistryLandingPage from "../pages/registries/RegistryLandingPage";
import WardsRegistryPage from "../pages/registries/WardsRegistryPage";
import ErfsRegistryPage from "../pages/registries/ErfsRegistryPage";
import PremisesRegistryPage from "../pages/registries/PremisesRegistryPage";
import MetersRegistryPage from "../pages/registries/MetersRegistryPage";
import TrnsRegistryPage from "../pages/registries/TrnsRegistryPage";
import MreadRegistryPage from "../pages/registries/MreadRegistryPage";
import AccountsRegistryPage from "../pages/registries/AccountsRegistryPage";
import MreadStagingPage from "../pages/registries/MreadStagingPage";
import TalkToUsDevPage from "../pages/registries/TalkToUsDevPage";
import TalkToUsTestEnquiry from "../pages/registries/TalkToUsTestEnquiry";
import { canManageTalkToUsSettings, hasManagedTalkToUsPush, pushEnvironment, talkToUsReaderRoles } from "../pages/registries/talkToUsNavigation";

import ReportsLandingPage from "../pages/reports/ReportsLandingPage";
import GeneratedReportsPage from "../pages/reports/GeneratedReportsPage";
import NoAccessReportPage from "../pages/reports/NoAccessReportPage";
import UserActivityReportPage from "../pages/reports/UserActivityReportPage";
import GeneralMonthlyReportPage from "../pages/reports/GeneralMonthlyReportPage";
import AnomalyReportPage from "../pages/reports/AnomalyReportPage";
import NormalisationReportPage from "../pages/reports/NormalisationReportPage";

import OperationalTeamsPage from "../pages/operations/OperationalTeamsPage";
import TcUploadsPage from "../pages/operations/TcUploadsPage";
import TrnBgoUploadPage from "../pages/operations/TrnBgoUploadPage";
import ItoPage from "../pages/operations/ItoPage";
import TargetedBatchesPage from "../pages/operations/TargetedBatchesPage";
import TargetedBatchDraftPage from "../pages/operations/TargetedBatchDraftPage";
import TargetedBatchDashboardPage from "../pages/operations/TargetedBatchDashboardPage";
import ItoDashboardPage from "../pages/operations/ItoDashboardPage";
import TargetedBatchDetailsPage from "../pages/operations/TargetedBatchDetailsPage";
import TargetedBatchFinalReportPage from "../pages/operations/TargetedBatchFinalReportPage";
import TargetedBatchAllocationPage from "../pages/operations/TargetedBatchAllocationPage";
import TargetedBatchAllocationMatrixPage from "../pages/operations/TargetedBatchAllocationMatrixPage";
import TargetedBatchAllocationMapPage from "../pages/operations/TargetedBatchAllocationMapPage";
import BatchStatsPage from "../pages/operations/BatchStatsPage";
import TcUploadDetailsPage from "../pages/operations/TcUploadDetailsPage";
import TcBgoPage from "../pages/operations/TcBgoPage";
import TcFinalReportPage from "../pages/operations/TcFinalReportPage";
import BgoDashboardPage from "../pages/operations/BgoDashboardPage";
import MdBgoRegisterPage from "../pages/operations/MdBgoRegisterPage";
import MdBgoDashboardPage from "../pages/operations/MdBgoDashboardPage";
import MdBgoMapDashboardPage from "../pages/operations/MdBgoMapDashboardPage";
import MdBgoPlanningPage from "../pages/operations/MdBgoPlanningPage";
import MdBgoAllocationPage from "../pages/operations/MdBgoAllocationPage";
import BmdBgoPage from "../pages/operations/BmdBgoPage";
import MdBgoRowsPage from "../pages/operations/MdBgoRowsPage";
import MdBgoBatchMapPage from "../pages/operations/MdBgoBatchMapPage";
import TrnBgoRegisterPage from "../pages/operations/TrnBgoRegisterPage";
import TrnBgoRowsPage from "../pages/operations/TrnBgoRowsPage";
import TrnBgoBatchMapPage from "../pages/operations/TrnBgoBatchMapPage";
import TcBgoDashboardPage from "../pages/operations/TcBgoDashboardPage";

import MapPage from "../pages/maps/MapPage";
import ErfsPage from "@/pages/ward-scope/ErfsPage";
import PremisesPage from "@/pages/ward-scope/PremisesPage";
import MetersPage from "../pages/ward-scope/MetersPage";

import ProfilePage from "../pages/profile/ProfilePage";
import MreadStagingControllerPage from "../pages/admin/MreadStagingControllerPage";
import TalkToUsSettingsPage, { AdminSettingsPage } from "../pages/admin/TalkToUsSettingsPage";
import PushNotificationsPage from "../pages/admin/PushNotificationsPage";
import FwrMonitoringPage from "../pages/admin/FwrMonitoringPage";
import UsersPage from "../pages/users/UsersPage";

import PrepaidSales from "../pages/sales/PrepaidSales";
import NonGpsBatchPlanningPage from "../pages/sales/NonGpsBatchPlanningPage";
import BatchesGeofencesPage from "../pages/sales/BatchesGeofencesPage";
import SalesReportingPage from "../pages/sales/SalesReportingPage";
import SalesBatchReportPage from "../pages/sales/SalesBatchReportPage";
import SalesBatchMapPage from "../pages/sales/SalesBatchMapPage";
import GeoFencesPage from "../pages/operations/GeoFencesPage";

const ALL_OPERATIONAL_ROLES = ["SPU", "ADM", "MNG", "SPV", "FWR"];
const MANAGEMENT_ROLES = ["SPU", "ADM", "MNG", "SPV"];
const ADMIN_ROLES = ["SPU", "ADM", "MNG"];
// DR-R001 section 4: allocating or issuing work is a Manager and supervisor
// job. A super user and an administrator can see the work but do not send it.
const CREDIT_CONTROL_ROLES = ["MNG", "SPV"];
const MREAD_STAGING_CONTROLLER_ROLES = ["SPU", "MNG", "SPV"];

function AccountProfile() {
  const { role } = useAuth();
  return role === "SALES" ? <SalesProfile /> : <ProfilePage />;
}

function TestEnquiryRoute() {
  const { profile } = useAuth();
  return firebaseProjectId === "ireps-test" && canManageTalkToUsSettings(profile, firebaseProjectId)
    ? <TalkToUsTestEnquiry /> : <Navigate to="/access-denied" replace />;
}

export default function AppRoutes() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        {hasManagedTalkToUsPush(firebaseProjectId) && <Route path="/confirm-device" element={
          <main className="page auth-page">
            <section className="panel">
              <h1>Confirm this device in iREPS {pushEnvironment(firebaseProjectId)}</h1>
              <p>Open the SMS link with the matching iREPS app on your Android phone to confirm its push address.</p>
            </section>
          </main>
        } />}
        <Route path="/complete-invitation" element={<OfficeChangePassword />} />
        <Route path="/pending-approval" element={<PendingApprovalPage />} />

        <Route
          element={
            <ProtectedRoute>
              <AccountConsole />
            </ProtectedRoute>
          }
        >
          <Route path="/" element={<Navigate to="/dashboard" replace />} />

          {firebaseProjectId === "ireps-test" && <Route path="/talk-to-us/test-enquiry" element={<TestEnquiryRoute />} />}
          <Route
            path="/talk-to-us/:view?"
            element={
              <RoleRoute allowedRoles={talkToUsReaderRoles}>
                <TalkToUsDevPage />
              </RoleRoute>
            }
          />

          <Route
            path="/dashboard"
            element={
              <RoleRoute allowedRoles={ALL_OPERATIONAL_ROLES}>
                <DashboardPage />
              </RoleRoute>
            }
          />

          {/* DASHBOARD */}

          <Route
            path="/dashboard/project-population"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <ProjectPopulationDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/dashboard/meters"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MetersRegistryDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/dashboard/trns"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TrnRegistryDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/dashboard/activity"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <ActivityReportDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/dashboard/anomalies"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <AnomaliesDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/dashboard/customer-categories"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <CustomerCategoriesDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/dashboard/customer-categories/:categoryKey"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <CustomerCategoryDashboardPage />
              </RoleRoute>
            }
          />

          <Route path="/access-denied" element={<AccessDeniedPage />} />

          {/* SALES */}

          <Route
            path="/sales"
            element={<Navigate to="/sales/table" replace />}
          />

          <Route
            path="/sales/table"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <PrepaidSales />
              </RoleRoute>
            }
          />

          <Route
            path="/sales/non-gps-batch-planning"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <NonGpsBatchPlanningPage />
              </RoleRoute>
            }
          />

          <Route
            path="/sales/batches-geofences"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <BatchesGeofencesPage />
              </RoleRoute>
            }
          />

          <Route
            path="/sales/reporting"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <SalesReportingPage />
              </RoleRoute>
            }
          />

          <Route
            path="/sales/allocation-matrix"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TargetedBatchAllocationMatrixPage />
              </RoleRoute>
            }
          />

          <Route
            path="/sales/reporting/:tbId/map"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <SalesBatchMapPage />
              </RoleRoute>
            }
          />

          <Route
            path="/sales/reporting/:tbId"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <SalesBatchReportPage />
              </RoleRoute>
            }
          />

          {/* REGISTRIES */}

          <Route
            path="/registries"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <RegistryLandingPage />
              </RoleRoute>
            }
          />

          <Route
            path="/registries/wards"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <WardsRegistryPage />
              </RoleRoute>
            }
          />

          <Route
            path="/registries/erfs"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <ErfsRegistryPage />
              </RoleRoute>
            }
          />

          <Route
            path="/registries/premises"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <PremisesRegistryPage />
              </RoleRoute>
            }
          />

          <Route
            path="/registries/meters"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MetersRegistryPage />
              </RoleRoute>
            }
          />

          <Route
            path="/registries/trns"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TrnsRegistryPage />
              </RoleRoute>
            }
          />

          <Route
            path="/registries/mread"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MreadRegistryPage />
              </RoleRoute>
            }
          />

          <Route
            path="/registries/mread-staging"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MreadStagingPage />
              </RoleRoute>
            }
          />

          <Route
            path="/registries/accounts"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <AccountsRegistryPage />
              </RoleRoute>
            }
          />

          {/* REPORTS */}

          <Route
            path="/reports"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <ReportsLandingPage />
              </RoleRoute>
            }
          />

          <Route
            path="/reports/generated"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <GeneratedReportsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/reports/no-access"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <NoAccessReportPage />
              </RoleRoute>
            }
          />

          <Route
            path="/reports/user-activity"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <UserActivityReportPage />
              </RoleRoute>
            }
          />

          <Route
            path="/reports/general-monthly"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <GeneralMonthlyReportPage />
              </RoleRoute>
            }
          />

          {/* GMR-R037: the same page with the General Report already chosen. */}
          <Route
            path="/reports/general-report"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <GeneralMonthlyReportPage />
              </RoleRoute>
            }
          />

          <Route
            path="/reports/anomaly"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <AnomalyReportPage />
              </RoleRoute>
            }
          />

          <Route
            path="/reports/normalisation"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <NormalisationReportPage />
              </RoleRoute>
            }
          />

          {/* OPERATIONS */}

          <Route
            path="/operations"
            element={<Navigate to="/operations/ito" replace />}
          />

          {/* DR-R001 section 4: only a Manager and a supervisor issue this
              work, so the route carries the same rule as the buttons. */}
          <Route
            path="/operations/ito/:astId/:work"
            element={
              <RoleRoute allowedRoles={CREDIT_CONTROL_ROLES}>
                <ItoPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/trn-bgo"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TrnBgoRegisterPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/trn-bgo/upload"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TrnBgoUploadPage />
              </RoleRoute>
            }
          />
          <Route
            path="/operations/tc-uploads"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TcUploadsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/trn-bgo/allocation"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MdBgoAllocationPage bulkMode />
              </RoleRoute>
            }
          />
          <Route
            path="/operations/trn-bgo/map"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TrnBgoBatchMapPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/trn-bgo/dashboard"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <BgoDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/trn-bgo-rows"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TrnBgoRowsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/tc-uploads"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TrnBgoRegisterPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/targeted-batches"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TargetedBatchesPage />
              </RoleRoute>
            }
          />

          {/* Targeted Batch rules TB-R047: the Allocation Map. */}
          <Route
            path="/operations/targeted-batches/allocation-map"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TargetedBatchAllocationMapPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/targeted-batches/draft"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TargetedBatchDraftPage />
              </RoleRoute>
            }
          />

          {/* UI-R009 0.4.0: no shared Operations Dashboard; ITO opens directly at
              /operations/ito and each operation owns its own dashboard. */}
          <Route
            path="/operations/ito"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <ItoDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/dashboard"
            element={<Navigate to="/operations/ito" replace />}
          />

          <Route
            path="/operations/ito-dashboard"
            element={<Navigate to="/operations/ito" replace />}
          />

          <Route
            path="/operations/tb-dashboard"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TargetedBatchDashboardPage />
              </RoleRoute>
            }
          />

          {/* Targeted Batch rules TB-R057 (1.3.55): Batch Stats. */}
          <Route
            path="/operations/targeted-batches/stats"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <BatchStatsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/targeted-batches/:tbId"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TargetedBatchDetailsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/targeted-batches/:tbId/final-report"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TargetedBatchFinalReportPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/targeted-batches/:tbId/allocation"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TargetedBatchAllocationPage />
              </RoleRoute>
            }
          />

          <Route path="/operations/trn-bgo/source/:sourceFileId" element={<RoleRoute allowedRoles={MANAGEMENT_ROLES}><TrnBgoSourcePage /></RoleRoute>} />
          <Route
            path="/operations/tc-uploads/:tcId"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TcUploadDetailsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/tc-uploads/:tcId/bgo"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TcBgoPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/tc-uploads/:tcId/bgo-dashboard"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TcBgoDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/tc-uploads/:tcId/final-report"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <TcFinalReportPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/bgo-dashboard"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <BgoDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/bgo"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MdBgoRegisterPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/bgo/dashboard"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MdBgoDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/bgo/dashboard/map"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MdBgoMapDashboardPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/bgo/:batchId/map"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MdBgoBatchMapPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/bgo/plan"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MdBgoPlanningPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/bgo/allocation"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MdBgoAllocationPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/md-bgo-rows"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MdBgoRowsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/teams"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <OperationalTeamsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/geo-fences"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <GeoFencesPage />
              </RoleRoute>
            }
          />

          <Route
            path="/operations/wms-dashboard"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <ComingSoonPage
                  title="WMS Dashboard"
                  description="Ward workorder control cockpit for office-issued work."
                />
              </RoleRoute>
            }
          />

          {/* WARD SCOPE */}

          <Route
            path="/ward-scope/map"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MapPage />
              </RoleRoute>
            }
          />

          <Route
            path="/ward-scope/erfs"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <ErfsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/ward-scope/premises"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <PremisesPage />
              </RoleRoute>
            }
          />

          <Route
            path="/ward-scope/meters"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <MetersPage />
              </RoleRoute>
            }
          />

          <Route
            path="/maps"
            element={<Navigate to="/ward-scope/maps" replace />}
          />

          {/* ADMIN */}

          <Route
            path="/admin/service-providers"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <ComingSoonPage
                  title="Service Providers"
                  description="LM-wide service provider oversight."
                />
              </RoleRoute>
            }
          />

          <Route
            path="/admin/users"
            element={
              // UI-R002: managers and supervisors of every company; never field workers.
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <UsersPage />
              </RoleRoute>
            }
          />

          <Route
            path="/admin/fwr-monitoring"
            element={
              <RoleRoute allowedRoles={MANAGEMENT_ROLES}>
                <FwrMonitoringPage />
              </RoleRoute>
            }
          />

          <Route
            path="/admin/mread-staging-controller"
            element={
              <RoleRoute allowedRoles={MREAD_STAGING_CONTROLLER_ROLES}>
                <MreadStagingControllerPage />
              </RoleRoute>
            }
          />

          <Route
            path="/admin/settings"
            element={
              <RoleRoute allowedRoles={ADMIN_ROLES}>
                <AdminSettingsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/admin/settings/push-notifications/:section?"
            element={
              <RoleRoute allowedRoles={["SPU"]}>
                <PushNotificationsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/admin/settings/talk-to-us"
            element={
              <RoleRoute allowedRoles={["SPU"]}>
                <TalkToUsSettingsPage />
              </RoleRoute>
            }
          />

          <Route
            path="/profile"
            element={
              <RoleRoute allowedRoles={[...ALL_OPERATIONAL_ROLES, "SALES"]}>
                <AccountProfile />
              </RoleRoute>
            }
          />

          <Route
            path="/admin"
            element={
              <RoleRoute allowedRoles={ADMIN_ROLES}>
                <ComingSoonPage
                  title="Admin"
                  description="Controlled administration tools for users, service providers, teams, and settings."
                  cards={[
                    {
                      title: "Users",
                      description:
                        "Review users, roles, onboarding, and authorisation.",
                    },
                    {
                      title: "Settings",
                      description:
                        "Manage dropdown/select options and platform configuration.",
                    },
                  ]}
                />
              </RoleRoute>
            }
          />
        </Route>

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
