"use client";
import * as Dialog from "@radix-ui/react-dialog";
import {
  BackpackIcon,
  CalendarIcon,
  ChatBubbleIcon,
  CheckCircledIcon,
  ChevronRightIcon,
  Cross2Icon,
  FileTextIcon,
  GearIcon,
  HamburgerMenuIcon,
  HomeIcon,
  IdCardIcon,
  PersonIcon,
  ReaderIcon,
  ViewVerticalIcon,
} from "@radix-ui/react-icons";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";
import { ThemeSelector } from "./theme-selector";
import { Avatar } from "./ui";
export type ShellIdentity = {
  name: string;
  permission: string;
  admin: boolean;
  crm: boolean;
  teams: { name: string; role: string }[];
};
function Navigation({ identity, close }: { identity: ShellIdentity; close?: () => void }) {
  const path = usePathname();
  const link = (href: string, label: string, icon: ReactNode, active: boolean) => (
    <Link
      className="sidebar-link"
      href={href}
      title={label}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      onClick={close}
    >
      {icon}
      <span>{label}</span>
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
          <Image src="/boiler-blockchain.webp" alt="" width={36} height={36} priority unoptimized />
        </span>
        <span>
          BoilerBlockchain<small>Workspace</small>
        </span>
      </Link>
      <nav aria-label="Main navigation">
        <div className="nav-group">
          <p className="nav-heading">Personal</p>
          {link("/", "Overview", <HomeIcon />, path === "/")}
          {link("/work", "My Work", <CheckCircledIcon />, path === "/work")}
        </div>
        <div className="nav-group">
          <p className="nav-heading">Organization</p>
          {link("/members", "Members", <IdCardIcon />, path.startsWith("/members"))}
          {link("/teams", "Verticals", <PersonIcon />, path.startsWith("/teams"))}
          {link("/projects", "Projects", <BackpackIcon />, path.startsWith("/projects"))}
          {identity.crm
            ? link("/crm", "Relationships", <ReaderIcon />, path.startsWith("/crm"))
            : null}
          {link("/calendar", "Calendar", <CalendarIcon />, path.startsWith("/calendar"))}
        </div>
        <div className="nav-group">
          <p className="nav-heading">Knowledge</p>
          {link(
            "/meetings",
            "Meetings & Decisions",
            <ChatBubbleIcon />,
            path.startsWith("/meetings"),
          )}
          {link("/documents", "Documents", <FileTextIcon />, path.startsWith("/documents"))}
        </div>
        {identity.admin ? (
          <div className="nav-group">
            <p className="nav-heading">Management</p>
            {link("/admin/teams", "Administration", <PersonIcon />, path.startsWith("/admin"))}
          </div>
        ) : null}
      </nav>
      {identity.teams.length > 0 ? (
        <div className="nav-group team-context">
          <p className="nav-heading">Your verticals</p>
          {identity.teams.map((team) => (
            <div
              className="sidebar-team"
              key={team.name}
              title={
                team.name === "Education"
                  ? "Internal instructors and teaching assistants"
                  : undefined
              }
            >
              <span>{team.name}</span>
              <small>{team.role}</small>
            </div>
          ))}
        </div>
      ) : null}
      <div className="sidebar-bottom">
        {link("/settings", "Settings", <GearIcon />, path === "/settings")}
        <Link
          className="sidebar-person"
          href="/settings"
          onClick={close}
          aria-label={`Account settings for ${identity.name}`}
        >
          <Avatar name={identity.name} />
          <span>
            {identity.name}
            <small>{identity.permission}</small>
          </span>
        </Link>
      </div>
    </>
  );
}
function Breadcrumbs() {
  const path = usePathname();
  const module = [
    { path: "/work", name: "My Work", record: "Work" },
    { path: "/members/positions", name: "Positions", record: "Position" },
    { path: "/members", name: "Members", record: "Member" },
    { path: "/teams", name: "Verticals", record: "Vertical" },
    { path: "/projects", name: "Projects", record: "Project" },
    { path: "/calendar", name: "Calendar", record: "Event" },
    { path: "/meetings", name: "Meetings & Decisions", record: "Meeting" },
    { path: "/documents", name: "Documents", record: "Document" },
  ].find((item) => path === item.path || path.startsWith(`${item.path}/`));
  const crumbs = module
    ? path === module.path
      ? [{ name: "Workspace", href: "/" }, { name: module.name }]
      : [{ name: module.name, href: module.path }, { name: module.record }]
    : path.startsWith("/admin")
      ? [
          { name: "Administration", href: "/admin/teams" },
          {
            name: path.endsWith("/report")
              ? "Membership report"
              : path.startsWith("/admin/positions")
                ? "Positions"
                : path.startsWith("/admin/access-review")
                  ? "Access review"
                  : "Members",
          },
        ]
      : path.startsWith("/crm")
        ? [
            { name: "Relationships", href: "/crm" },
            {
              name:
                path === "/crm"
                  ? "Organizations"
                  : path === "/crm/pipeline"
                    ? "Pipeline"
                    : path.includes("/opportunities/")
                      ? "Opportunity"
                      : "Organization",
            },
          ]
        : [
            { name: "Workspace", href: "/" },
            { name: path === "/settings" ? "Settings" : "Overview" },
          ];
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
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  if (!identity || path === "/login" || path === "/access-request") return children;
  return (
    <div
      className={`app-frame${collapsed ? " sidebar-collapsed" : ""}`}
      data-view={
        path === "/"
          ? "overview"
          : path.startsWith("/admin")
            ? "administration"
            : path.startsWith("/crm")
              ? "relationships"
              : path.split("/")[1]
      }
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="app-sidebar">
        <Navigation identity={identity} />
      </aside>
      <div className="app-body">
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
                <Navigation identity={identity} close={() => setOpen(false)} />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <Breadcrumbs />
          <div className="topbar-end">
            <ThemeSelector />
            <Link
              className="topbar-account"
              href="/settings"
              aria-label={`Account settings for ${identity.name}`}
            >
              <Avatar name={identity.name} />
            </Link>
          </div>
        </header>
        <div id="main-content" tabIndex={-1}>
          {children}
        </div>
      </div>
    </div>
  );
}
