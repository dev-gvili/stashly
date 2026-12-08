import {
  chooseGpuMemoryGB,
  chosenGpuMemoryGB,
  gpuBudgetMB,
  GPU_MEMORY_CHOICES,
  type AiDevice,
} from '@/ai/capabilities'
import { DropdownIcon, LockFillIcon } from '@/components/icons'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select'
import { useState } from 'react'
import { SettingsInfoCard, SettingsInfoRow } from './settings-info-card'

const choiceLabel = (memoryGB: number) =>
  memoryGB === GPU_MEMORY_CHOICES.at(-1) ? `${memoryGB} GB or more` : `${memoryGB} GB`

/** This device: the graphics card the models run on, and how much memory they may use. */
export function AiDeviceCard({ device }: { device: AiDevice | null }) {
  return (
    <SettingsInfoCard title="This device" note="Saved in this browser only">
      <SettingsInfoRow label="Graphics card" description="As reported by the browser">
        {device && (device.webgpu ? `${device.gpuName ?? 'Not named'}, WebGPU on` : 'WebGPU not available')}
      </SettingsInfoRow>
      {device?.webgpu && <MemoryRow />}
      <div className="flex items-center gap-2.5 bg-muted px-5 py-3.5 text-xs text-muted-foreground">
        <LockFillIcon aria-hidden className="size-4 shrink-0" />
        These models run in your browser. Your files aren't sent to an AI service.
      </div>
    </SettingsInfoCard>
  )
}

/** Only drawn once the browser has answered, so it can read localStorage as it renders. */
function MemoryRow() {
  const [memoryGB, setMemoryGB] = useState(chosenGpuMemoryGB)
  const [failed, setFailed] = useState(false)

  const choose = (value: string) => {
    const saved = chooseGpuMemoryGB(Number(value))
    setFailed(!saved)
    if (saved) setMemoryGB(Number(value))
  }

  return (
    <SettingsInfoRow
      label="Graphics memory"
      description={
        failed
          ? "Couldn't save. This browser blocks storage"
          : `Browsers don't report it. Models use up to ${gpuBudgetMB(memoryGB) / 1000} GB of ${memoryGB} GB`
      }
    >
      <Select value={String(memoryGB)} onValueChange={choose}>
        <SelectTrigger size="sm" aria-label="Graphics memory" className="text-xs text-foreground">
          <SelectValue />
          <DropdownIcon aria-hidden className="size-4 opacity-50" />
        </SelectTrigger>
        <SelectContent>
          {GPU_MEMORY_CHOICES.map((choice) => (
            <SelectItem key={choice} value={String(choice)}>
              {choiceLabel(choice)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingsInfoRow>
  )
}
