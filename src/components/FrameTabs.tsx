import type { ReactNode } from "react"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"

const views = [
  { value: "landscape", label: "Landscape" },
  { value: "portrait", label: "Portrait" },
  { value: "ipad", label: "iPad" },
] as const

// Astro passes each named slot as a prop, which its type checker cannot see, so they are optional.
type Props = Partial<Record<(typeof views)[number]["value"], ReactNode>>

// Panels stay mounted so that every capture is in the page with JavaScript off.
export default function FrameTabs(props: Props) {
  return (
    <Tabs defaultValue="landscape">
      <TabsList aria-label="Device and orientation">
        {views.map((v) => (
          <TabsTab key={v.value} value={v.value}>{v.label}</TabsTab>
        ))}
      </TabsList>
      {views.map((v) => (
        <TabsPanel key={v.value} value={v.value} keepMounted>{props[v.value]}</TabsPanel>
      ))}
    </Tabs>
  )
}
