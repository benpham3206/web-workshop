import type { ReactNode } from "react"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"

// Tabs over three panels, written as named slots in the page. Rename the
// panels for your own site; the keyboard and no-JavaScript tests use these names.
const panels = [
  { value: "canon", label: "Canon" },
  { value: "budgets", label: "Budgets" },
  { value: "tests", label: "Tests" },
] as const

// Astro passes each named slot as a prop, which its type checker cannot see, so they are optional.
type Props = Partial<Record<(typeof panels)[number]["value"], ReactNode>>

// Panels stay mounted so that every panel is in the page with JavaScript off.
export default function ExampleTabs(props: Props) {
  return (
    <Tabs defaultValue="canon">
      <TabsList aria-label="What make verify checks">
        {panels.map((p) => (
          <TabsTab key={p.value} value={p.value}>{p.label}</TabsTab>
        ))}
      </TabsList>
      {panels.map((p) => (
        <TabsPanel key={p.value} value={p.value} keepMounted>{props[p.value]}</TabsPanel>
      ))}
    </Tabs>
  )
}
