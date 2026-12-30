import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import './index.css'
import App from './App.jsx'
import AdminDashboard from './admin/AdminDashboard.jsx'
import InquiryManagement from './admin/InquiryManagement.jsx'
import AdminLogin from './admin/AdminLogin.jsx'
import CompleteInvitation from './admin/CompleteInvitation.jsx'
import CustomerManagement from './admin/CustomerManagement.jsx'
import ProjectManagement from './admin/ProjectManagement.jsx'
import WebsiteManagement from './admin/WebsiteManagement.jsx'
import SettingsPage from './admin/SettingsPage.jsx'
import ProtectedRoute from './admin/ProtectedRoute.jsx'
import AboutPage from './pages/AboutPage.jsx'
import MaterialPage from './pages/MaterialPage.jsx'
import NotFound from './pages/NotFound.jsx'
import PortfolioIndex from './pages/PortfolioIndex.jsx'
import PortfolioProject from './pages/PortfolioProject.jsx'
import ServicePage from './pages/ServicePage.jsx'
import TeamPage from './pages/TeamPage.jsx'
import YearInReview from './pages/YearInReview.jsx'
import { AuthProvider } from './auth/AuthContext.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<App />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/about/team" element={<TeamPage />} />
          <Route path="/about/year-in-review" element={<YearInReview />} />
          <Route path="/services/:slug" element={<ServicePage />} />
          <Route path="/materials/:slug" element={<MaterialPage />} />
          <Route path="/portfolio" element={<PortfolioIndex />} />
          <Route path="/portfolio/:slug" element={<PortfolioProject />} />
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin/invite" element={<CompleteInvitation />} />
          <Route path="/admin" element={<ProtectedRoute />}>
            <Route index element={<AdminDashboard />} />
            <Route path="inquiries/:inquiryId?" element={<InquiryManagement />} />
            {/* The former Staff Management page is the Team tab of Settings. */}
            <Route path="staff" element={<Navigate replace to="/admin/settings/team" />} />
            <Route path="customers/:customerId?" element={<CustomerManagement />} />
            <Route path="projects/:projectId?" element={<ProjectManagement />} />
            <Route path="website" element={<WebsiteManagement />} />
            <Route path="settings/:tab?" element={<SettingsPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
)
