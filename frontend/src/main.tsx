import React from 'react';
import ReactDOM from 'react-dom/client';
import { ChakraProvider, ColorModeScript } from '@chakra-ui/react';
import { MotionConfig } from 'framer-motion';
import { BrowserRouter as Router } from 'react-router-dom';
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/dm-sans/700.css';
import '@fontsource/caveat/400.css';
import '@fontsource/caveat/600.css';
import App from './App';
import theme, { darkOnlyColorModeManager } from './theme';
import { ScanProvider } from './contexts/ScanContext';

// The app is dark only: overwrite any old saved 'light' value before render.
darkOnlyColorModeManager.set('dark');

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ColorModeScript initialColorMode="dark" type="localStorage" />
    <ChakraProvider theme={theme} colorModeManager={darkOnlyColorModeManager}>
      <MotionConfig reducedMotion="user">
        <Router>
          <ScanProvider>
            <App />
          </ScanProvider>
        </Router>
      </MotionConfig>
    </ChakraProvider>
  </React.StrictMode>
);
