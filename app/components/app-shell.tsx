"use client";
import type { ShellIdentity } from "@/lib/workspace/shell-identity";
import * as Dialog from "@radix-ui/react-dialog";
import {
  BackpackIcon,
  CalendarIcon,
  ChatBubbleIcon,
  CheckCircledIcon,
  ChevronRightIcon,
  Cross2Icon,
  CubeIcon,
  FileTextIcon,
  GearIcon,
  HamburgerMenuIcon,
  HomeIcon,
  IdCardIcon,
  LayersIcon,
  LockClosedIcon,
  MagnifyingGlassIcon,
  TargetIcon,
  ViewVerticalIcon,
} from "@radix-ui/react-icons";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";
import { AccountMenu } from "./account-menu";
import { CommandMenu } from "./command-menu";
import {
  type IconName,
  type Navigation as NavigationModel,
  activeHref,
  breadcrumbsFor,
  buildNavigation,
  commandDestinations,
  phoneDestinations,
  sectionOf,
} from "./navigation-model";

export type { ShellIdentity };

const ICONS: Record<Exclude<IconName, "pinned">, ReactNode> = {
  home: <HomeIcon />,
  work: <CheckCircledIcon />,
  people: <IdCardIcon />,
  organizations: <CubeIcon />,
  deals: <TargetIcon />,
  projects: <BackpackIcon />,
  meetings: <ChatBubbleIcon />,
  verticals: <LayersIcon />,
  calendar: <CalendarIcon />,
  documents: <FileTextIcon />,
  admin: <LockClosedIcon />,
  settings: <GearIcon />,
};

function Sidebar({
  identity,
  model,
  active,
  onSearch,
  close,
}: {
  identity: ShellIdentity;
  model: NavigationModel;
  active: string | null;
  onSearch: () => void;
  close?: () => void;
}) {
  const link = (entry: NavigationModel["footer"][number]) => (
    <Link
      key={entry.href}
      className={`sidebar-link${entry.icon === "pinned" ? " sidebar-pinned" : ""}`}
      href={entry.href}
      title={entry.label}
      aria-current={active === entry.href ? "page" : undefined}
      onClick={close}
    >
      {entry.icon === "pinned" ? (
        <span className="nav-pinned-dot" aria-hidden="true" />
      ) : (
        ICONS[entry.icon]
      )}
      <span>{entry.label}</span>
    </Link>
  );
  return (
    <>
      <Link
        className="organization-mark"
        href="/"
        onClick={close}
        aria-label="BoilerBlockchain Workspace"
      >
        <span className="brand-monogram">
          <Image src="/boiler-blockchain.webp" alt="" width={44} height={44} priority unoptimized />
        </span>
        <span>
          Boiler Blockchain<small>Workspace</small>
        </span>
      </Link>
      <button
        className="command-trigger"
        type="button"
        onClick={onSearch}
        aria-label="Search or jump to"
        aria-keyshortcuts="Meta+K Control+K"
        title="Search or jump to (⌘K)"
      >
        <MagnifyingGlassIcon aria-hidden="true" />
        <span>Search or jump to…</span>
        <kbd>⌘K</kbd>
      </button>
      <nav aria-label="Main navigation">
        {model.sections.map((section) => (
          <div className="nav-group" key={section.id}>
            {section.heading ? <p className="nav-heading">{section.heading}</p> : null}
            {section.items.map(link)}
          </div>
        ))}
      </nav>
      <div className="sidebar-bottom">
        {model.footer.map(link)}
        <AccountMenu name={identity.name} permission={identity.permission} onNavigate={close} />
      </div>
    </>
  );
}

function Breadcrumbs({ path }: { path: string }) {
  const crumbs = breadcrumbsFor(path);
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <ol>
        {crumbs.map((crumb, index) => (
          <li key={crumb.name}>
            {index > 0 ? <ChevronRightIcon aria-hidden="true" /> : null}
            {crumb.href ? (
              <Link href={crumb.href}>{crumb.name}</Link>
            ) : (
              <span aria-current="page">{crumb.name}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function AppShell({
  identity,
  children,
}: { identity: ShellIdentity | null; children?: ReactNode }) {
  const path = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  if (!identity || path === "/login" || path === "/access-request") return children;
  const model = buildNavigation(identity);
  const active = activeHref(model, path);
  const openSearch = () => {
    setOpen(false);
    setSearchOpen(true);
  };
  return (
    <div
      className={`app-frame${collapsed ? " sidebar-collapsed" : ""}`}
      data-view={path === "/" ? "overview" : path.split("/")[1]}
      data-section={sectionOf(path)}
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="app-sidebar">
        <Sidebar identity={identity} model={model} active={active} onSearch={openSearch} />
      </aside>
      <div className="app-body">
        <CommandMenu
          open={searchOpen}
          onOpenChange={setSearchOpen}
          destinations={commandDestinations(model)}
        />
        <header className="app-topbar">
          <button
            className="icon-button sidebar-toggle"
            type="button"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            <ViewVerticalIcon aria-hidden="true" />
          </button>
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger asChild>
              <button
                className="icon-button mobile-nav-trigger"
                type="button"
                aria-label="Open navigation"
              >
                <HamburgerMenuIcon />
              </button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="drawer-overlay" />
              <Dialog.Content className="mobile-sidebar">
                <Dialog.Title className="sr-only">Workspace navigation</Dialog.Title>
                <Dialog.Description className="sr-only">
                  Navigate your authorized BoilerBlockchain workspaces.
                </Dialog.Description>
                <Dialog.Close asChild>
                  <button
                    className="icon-button drawer-close"
                    type="button"
                    aria-label="Close navigation"
                  >
                    <Cross2Icon />
                  </button>
                </Dialog.Close>
                <Sidebar
                  identity={identity}
                  model={model}
                  active={active}
                  onSearch={openSearch}
                  close={() => setOpen(false)}
                />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <Breadcrumbs path={path} />
        </header>
        <div id="main-content" tabIndex={-1}>
          {children}
        </div>
      </div>
      <nav className="phone-bar" aria-label="Main sections">
        {phoneDestinations(identity).map((entry) => (
          <Link
            key={entry.href}
            href={entry.href}
            // A pinned project is lit in the sidebar; here its section is.
            aria-current={sectionOf(entry.href) === sectionOf(path) ? "page" : undefined}
          >
            {entry.icon === "pinned" ? null : ICONS[entry.icon]}
            <span>{entry.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
