import {
  aiBudgetMB,
  chooseGpuMemoryGB,
  DEFAULT_GPU_MEMORY_GB,
  GPU_MEMORY_CHOICES,
  storedGpuMemoryGB,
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
        {device &&
          (device.webgpu
            ? `${device.modelName ?? device.gpuName ?? 'Not named'}, WebGPU on`
            : 'WebGPU not available')}
      </SettingsInfoRow>
      {device?.webgpu && <MemoryRow device={device} />}
      <div className="flex items-center gap-2.5 bg-muted px-5 py-3.5 text-xs text-muted-foreground">
        <LockFillIcon aria-hidden className="size-4 shrink-0" />
        These models run in your browser. Your files aren't sent to an AI service.
      </div>
    </SettingsInfoCard>
  )
}

/** What the memory row says under its label. */
function memoryDescription(device: AiDevice, chosenGB: number | null): string {
  const budgetGB = aiBudgetMB(device, chosenGB) / 1000
  if (!device.integrated) {
    const memoryGB = chosenGB ?? DEFAULT_GPU_MEMORY_GB
    return `Browsers don't report it. Models use up to ${budgetGB} GB of ${memoryGB} GB`
  }
  if (chosenGB !== null) return `Shares system memory. Models use up to ${budgetGB} GB, as chosen`
  return device.deviceMemoryGB
    ? `Shares system memory. Models use up to ${budgetGB} GB of this device's ${device.deviceMemoryGB} GB`
    : `Shares system memory. Models use up to ${budgetGB} GB`
}

/** Only drawn once the browser has answered, so it can read localStorage as it renders. */
function MemoryRow({ device }: { device: AiDevice }) {
  const [chosenGB, setChosenGB] = useState(storedGpuMemoryGB)
  const [failed, setFailed] = useState(false)

  const choose = (value: string) => {
    const saved = chooseGpuMemoryGB(Number(value))
    setFailed(!saved)
    if (saved) setChosenGB(Number(value))
  }

  // An integrated GPU with nothing chosen shows its automatic budget, not a card size.
  const selected = chosenGB ?? (device.integrated ? '' : DEFAULT_GPU_MEMORY_GB)

  return (
    <SettingsInfoRow
      label="Graphics memory"
      description={failed ? "Couldn't save. This browser blocks storage" : memoryDescription(device, chosenGB)}
    >
      <Select value={String(selected)} onValueChange={choose}>
        <SelectTrigger size="sm" aria-label="Graphics memory" className="text-xs text-foreground">
          <SelectValue placeholder="Automatic" />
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
