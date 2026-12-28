"use client";
import { type ThemePreference, setThemePreference } from "@/lib/theme";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { CheckIcon, DotsHorizontalIcon, GearIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import { useThemePreference } from "./theme-selector";
import { Avatar } from "./ui";

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

export function AccountMenu({
  name,
  permission,
  onNavigate,
}: { name: string; permission: string; onNavigate?: () => void }) {
  const theme = useThemePreference();
  return (
    <Menu.Root>
      <Menu.Trigger
        className="sidebar-person account-menu-trigger"
        aria-label={`Account menu for ${name}`}
      >
        <Avatar name={name} />
        <span className="account-menu-name" title={name}>
          {name}
          <small>{permission}</small>
        </span>
        <DotsHorizontalIcon aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="account-menu" side="top" align="start" sideOffset={6}>
          <Menu.Item asChild className="account-menu-item">
            <Link href="/settings" onClick={onNavigate}>
              <GearIcon aria-hidden="true" />
              Account settings
            </Link>
          </Menu.Item>
          <Menu.Separator className="account-menu-separator" />
          <Menu.Label className="account-menu-label">Theme</Menu.Label>
          <Menu.RadioGroup
            value={theme}
            onValueChange={(value) => setThemePreference(value as ThemePreference)}
          >
            {THEMES.map((option) => (
              <Menu.RadioItem key={option.value} value={option.value} className="account-menu-item">
                <Menu.ItemIndicator className="account-menu-indicator">
                  <CheckIcon aria-hidden="true" />
                </Menu.ItemIndicator>
                {option.label}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
