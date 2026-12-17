import type { ReactNode } from "react"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"

// Three facts a person checks before installing an app, as tabs over three panels. The page
// writes each panel as a named slot from src/data/facts.json; the keyboard and no-JavaScript
// tests use these names.
const panels = [
  { value: "devices", label: "Devices" },
  { value: "sensors", label: "Sensors" },
  { value: "privacy", label: "Privacy" },
] as const

// Astro passes each named slot as a prop, which its type checker cannot see, so they are optional.
type Props = Partial<Record<(typeof panels)[number]["value"], ReactNode>>

// Panels stay mounted so that every panel is in the page with JavaScript off. They hide as
// hidden="until-found" because the library's script hides a plain hidden panel with
// display: none !important, which takes its height and makes the card jump when the script loads.
export default function FactTabs(props: Props) {
  return (
    <Tabs defaultValue="devices" hiddenUntilFound>
      <TabsList aria-label="About the app">
        {panels.map((p) => (
          <TabsTab key={p.value} value={p.value}>{p.label}</TabsTab>
        ))}
      </TabsList>
      <div className="tab-panels">
        {panels.map((p) => (
          <TabsPanel key={p.value} value={p.value}>{props[p.value]}</TabsPanel>
        ))}
      </div>
    </Tabs>
  )
}
