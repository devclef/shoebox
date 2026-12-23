import React from 'react';
import {
  Flex,
  Heading,
  Link,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
  Spinner,
  Badge,
  IconButton,
  Stack,
  Drawer,
  DrawerBody,
  DrawerCloseButton,
  DrawerContent,
  DrawerOverlay,
  useDisclosure,
  Menu,
  MenuButton,
  MenuList,
  MenuItem,
  MenuDivider,
  Divider,
} from '@chakra-ui/react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { FaVideo, FaFileExport, FaTags, FaCog, FaEdit, FaBars, FaExclamationTriangle, FaBoxes, FaBoxOpen, FaEyeSlash, FaBan } from 'react-icons/fa';
import { useScanContext } from '../contexts/ScanContext';

interface LayoutProps {
  children: React.ReactNode;
}

interface NavLinkData {
  to: string;
  icon: React.ReactNode;
  label: string;
}

// Shared nav data: the desktop bar and the mobile drawer both use these.
export const primaryNavItems: NavLinkData[] = [
  { to: '/', icon: <FaVideo />, label: 'Home' },
  { to: '/boxes', icon: <FaBoxes />, label: 'Boxes' },
  { to: '/loose', icon: <FaBoxOpen />, label: 'Loose clips' },
];

export const moreNavItems: NavLinkData[] = [
  { to: '/bulk-edit', icon: <FaEdit />, label: 'Bulk Edit' },
  { to: '/missing', icon: <FaExclamationTriangle />, label: 'Missing' },
  { to: '/manage', icon: <FaTags />, label: 'Manage' },
  { to: '/system', icon: <FaCog />, label: 'System' },
];

export const moreNavFooterItems: NavLinkData[] = [
  { to: '/export', icon: <FaFileExport />, label: 'Export' },
  { to: '/hidden', icon: <FaEyeSlash />, label: 'Hidden' },
  { to: '/thrown-out', icon: <FaBan />, label: 'Thrown out' },
];

/** True when `to` is the current page. Home matches only '/'; others match their sub-paths too. */
export const isNavActive = (to: string, pathname: string): boolean =>
  to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`);

/** True on the watch pages (/watch/*), which draw their own header. */
export const isWatchRoute = (pathname: string): boolean =>
  pathname === '/watch' || pathname.startsWith('/watch/');

const Wordmark: React.FC = () => (
  <Heading
    as="h1"
    fontFamily="note"
    fontSize="34px"
    fontWeight="600"
    lineHeight="1"
    color="action.bg"
  >
    Shoebox
  </Heading>
);

interface DrawerNavListProps {
  pathname: string;
  onClick?: () => void;
  focusRing?: Record<string, string>;
}

// Mobile drawer list: primary items, the More items, a divider, then the footer items.
export const DrawerNavList: React.FC<DrawerNavListProps> = ({ pathname, onClick, focusRing }) => {
  const renderItem = (item: NavLinkData) => {
    const active = isNavActive(item.to, pathname);
    return (
      <Link
        key={item.to}
        as={RouterLink}
        to={item.to}
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        _focusVisible={focusRing}
        display="flex"
        alignItems="center"
        gap="12px"
        px={4}
        py={4}
        borderRadius="xl"
        width="100%"
        fontSize="lg"
        fontWeight={active ? '700' : '500'}
        color={active ? 'text.primary' : 'text.muted'}
        bg={active ? 'bg.raised' : 'transparent'}
        _hover={{ bg: 'bg.raised', color: 'text.primary', textDecoration: 'none' }}
      >
        <Flex>{item.icon}</Flex>
        <Flex>{item.label}</Flex>
      </Link>
    );
  };
  return (
    <Stack spacing={2}>
      {primaryNavItems.map(renderItem)}
      {moreNavItems.map(renderItem)}
      <Divider borderColor="border.subtle" />
      {moreNavFooterItems.map(renderItem)}
    </Stack>
  );
};

const Layout: React.FC<LayoutProps> = ({ children }) => {
  const focusRing = {
    outline: '3px solid var(--chakra-colors-focus-ring)',
    outlineOffset: '2px',
    boxShadow: 'none',
  };
  const location = useLocation();
  const { scanStatus } = useScanContext();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const showHeader = !isWatchRoute(location.pathname);

  const renderMenuItem = (item: NavLinkData) => (
    <MenuItem
      key={item.to}
      as={RouterLink}
      to={item.to}
      icon={<>{item.icon}</>}
      minH="44px"
      _focusVisible={focusRing}
    >
      {item.label}
    </MenuItem>
  );

  return (
    <Flex direction="column" minHeight="100vh">
      {showHeader && (
        <Flex
          as="header"
          position="sticky"
          top={0}
          zIndex={10}
          align="center"
          gap="32px"
          py="20px"
          px={{ base: '16px', lg: '48px' }}
          bg="bg.canvas"
          borderBottom="1px solid"
          borderColor="border.subtle"
        >
          <IconButton
            onClick={onOpen}
            size="md"
            borderRadius="full"
            variant="ghost"
            display={{ base: 'flex', lg: 'none' }}
            aria-label="Open menu"
            color="text.muted"
          >
            <FaBars />
          </IconButton>
          <Link
            as={RouterLink}
            to="/"
            display="inline-flex"
            alignItems="center"
            minH="44px"
            _hover={{ textDecoration: 'none' }}
            _focusVisible={focusRing}
          >
            <Wordmark />
          </Link>

          <Flex as="nav" align="center" gap="28px" display={{ base: 'none', lg: 'flex' }}>
            {primaryNavItems.map((item) => {
              const active = isNavActive(item.to, location.pathname);
              return (
                <Link
                  key={item.to}
                  as={RouterLink}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  _focusVisible={focusRing}
                  display="inline-flex"
                  alignItems="center"
                  minH="44px"
                  fontSize="15px"
                  fontWeight={active ? '700' : '500'}
                  color={active ? 'text.primary' : 'text.muted'}
                  _hover={{ color: 'text.primary', textDecoration: 'none' }}
                >
                  {item.label}
                </Link>
              );
            })}
          </Flex>

          <Flex ml="auto" align="center">
            <Menu>
              <MenuButton
                as={IconButton}
                icon={<FaCog />}
                aria-label="Settings and more"
                variant="ghost"
                borderRadius="full"
                color="text.muted"
                _hover={{ bg: 'bg.raised', color: 'text.primary' }}
              />
              <MenuList bg="bg.surface" borderColor="border.subtle">
                {moreNavItems.map(renderMenuItem)}
                <MenuDivider borderColor="border.subtle" />
                {moreNavFooterItems.map(renderMenuItem)}
              </MenuList>
            </Menu>
          </Flex>
        </Flex>
      )}

      {/* Mobile Drawer */}
      <AnimatePresence>
        {showHeader && isOpen && (
          <Drawer isOpen={isOpen} placement="left" onClose={onClose}>
            <DrawerOverlay />
            <DrawerContent bg="bg.surface">
              <DrawerCloseButton boxSize="44px" />
              <DrawerBody p={6}>
                <Flex align="center" mb={6}>
                  <Wordmark />
                </Flex>
                <DrawerNavList
                  pathname={location.pathname}
                  onClick={onClose}
                  focusRing={focusRing}
                />
              </DrawerBody>
            </DrawerContent>
          </Drawer>
        )}
      </AnimatePresence>

      {(scanStatus.inProgress || scanStatus.missingCount > 0) && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
        >
          <Alert
            status={scanStatus.missingCount > 0 && !scanStatus.inProgress ? 'warning' : 'info'}
            variant="subtle"
            borderRadius="xl"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.subtle"
            color="text.primary"
            mb={4}
          >
            <AlertIcon color="action.bg" />
            {scanStatus.inProgress ? (
              <Flex align="center">
                <Spinner size="sm" color="action.bg" mr={2} />
                <Flex direction="column">
                  <AlertTitle fontSize="sm" fontWeight="600">
                    Scan in progress
                  </AlertTitle>
                  {scanStatus.newVideosCount > 0 || scanStatus.updatedVideosCount > 0 ? (
                    <AlertDescription fontSize="xs" mt={1}>
                      Found <Badge ml={1}>{scanStatus.newVideosCount} new</Badge>
                      {' and updated '}
                      <Badge ml={1}>{scanStatus.updatedVideosCount} videos</Badge>
                    </AlertDescription>
                  ) : (
                    <AlertDescription fontSize="xs" ml={2}>
                      Scanning for videos...
                    </AlertDescription>
                  )}
                </Flex>
              </Flex>
            ) : (
              <Flex align="center">
                <Flex direction="column" flex="1">
                  <AlertTitle fontSize="sm" fontWeight="600">
                    {scanStatus.missingCount} missing file{scanStatus.missingCount !== 1 ? 's' : ''} detected
                  </AlertTitle>
                  <AlertDescription fontSize="xs" ml={2}>
                    Run a scan or visit the{' '}
                    <Link
                      as={RouterLink}
                      to="/missing"
                      display="inline-flex"
                      alignItems="center"
                      minH="44px"
                      color="action.bg"
                      fontWeight="600"
                      _hover={{ textDecoration: 'underline' }}
                      _focusVisible={focusRing}
                    >
                      Missing Files
                    </Link>{' '}
                    page for details.
                  </AlertDescription>
                </Flex>
              </Flex>
            )}
          </Alert>
        </motion.div>
      )}

      <Flex
        as="main"
        direction="column"
        w="100%"
        p={showHeader ? 4 : 0}
        maxW={showHeader ? 'container.xl' : 'none'}
        margin="0 auto"
        flex="1"
        data-width={showHeader ? undefined : 'full'}
      >
        {children}
      </Flex>
    </Flex>
  );
};

export default Layout;
