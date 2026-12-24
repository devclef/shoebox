import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Box } from '@chakra-ui/react';
import { Global, css } from '@emotion/react';
import Layout from './components/Layout';
import HomePage from './pages/HomePage';
import VideoDetailPage from './pages/VideoDetailPage';
import ExportPage from './pages/ExportPage';
import ManagementPage from './pages/ManagementPage';
import SystemInfoPage from './pages/SystemInfoPage';
import BulkEditPage from './pages/BulkEditPage';
import MissingVideosPage from './pages/MissingVideosPage';
import BoxesPage from './pages/BoxesPage';
import BoxPage from './pages/BoxPage';
import LooseClipsPage from './pages/LooseClipsPage';
import BestOfYearPage from './pages/BestOfYearPage';
import HiddenClipsPage from './pages/HiddenClipsPage';
import ThrownOutPage from './pages/ThrownOutPage';
import WatchDayPage from './pages/WatchDayPage';

/*
 * Native <select> and <datalist> popups are drawn by the browser and do not
 * inherit Chakra styles, so they get the theme tokens through CSS variables.
 */
const globalStyles = css`
  select,
  select option,
  select optgroup,
  datalist,
  datalist option {
    background-color: var(--chakra-colors-bg-surface) !important;
    border-color: var(--chakra-colors-border-control);
    color: var(--chakra-colors-text-primary) !important;
  }
`;

const App: React.FC = () => {
  return (
    <Box minH="100vh">
      <Global styles={globalStyles} />
      <Layout>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/videos/:id" element={<VideoDetailPage />} />
          <Route path="/unreviewed" element={<Navigate to="/" replace />} />
          <Route path="/export" element={<ExportPage />} />
          <Route path="/bulk-edit" element={<BulkEditPage />} />
          <Route path="/manage" element={<ManagementPage />} />
          <Route path="/missing" element={<MissingVideosPage />} />
          <Route path="/loose" element={<LooseClipsPage />} />
          <Route path="/best/:year" element={<BestOfYearPage />} />
          <Route path="/hidden" element={<HiddenClipsPage />} />
          <Route path="/thrown-out" element={<ThrownOutPage />} />
          <Route path="/system" element={<SystemInfoPage />} />
          <Route path="/boxes" element={<BoxesPage />} />
          <Route path="/boxes/:id" element={<BoxPage />} />
          <Route path="/timeline" element={<Navigate to="/" replace />} />
          <Route path="/watch/:day" element={<WatchDayPage />} />
        </Routes>
      </Layout>
    </Box>
  );
};

export default App;
