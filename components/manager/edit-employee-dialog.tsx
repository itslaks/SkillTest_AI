'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Pencil, Loader2, Camera } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { AvatarView } from '@/components/avatar/avatar-view'
import { AvatarPickerDialog } from '@/components/avatar/avatar-picker-dialog'
import { getAvatar3DId, toAvatar3DValue, type Avatar3DId } from '@/lib/avatar-options'

interface EditEmployeeDialogProps {
  employee: {
    id: string
    email: string
    full_name: string | null
    employee_id: string | null
    department: string | null
    domain: string | null
    avatar_url: string | null
  }
}

const departments = [
  'Engineering',
  'Marketing',
  'Sales',
  'HR',
  'Finance',
  'Operations',
  'Product',
  'Design',
  'Customer Success',
  'Other',
]

const domains = ['Tech', 'Business', 'Creative', 'Operations', 'General']

export function EditEmployeeDialog({ employee }: EditEmployeeDialogProps) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()
  const { toast } = useToast()
  const router = useRouter()
  const [formData, setFormData] = useState({
    full_name: employee.full_name || '',
    employee_id: employee.employee_id || '',
    department: employee.department || '',
    domain: employee.domain || 'General',
    avatar_url: employee.avatar_url || '',
  })

  function handleAvatarUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return

    if (!file.type.startsWith('image/')) {
      toast({
        title: 'Invalid avatar',
        description: 'Please choose an image file.',
        variant: 'destructive',
      })
      return
    }

    if (file.size > 750 * 1024) {
      toast({
        title: 'Avatar too large',
        description: 'Please choose an image below 750 KB.',
        variant: 'destructive',
      })
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFormData((current) => ({ ...current, avatar_url: reader.result as string }))
      }
    }
    reader.readAsDataURL(file)
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!formData.full_name.trim()) {
      toast({
        title: 'Missing name',
        description: 'Full name is required.',
        variant: 'destructive',
      })
      return
    }

    startTransition(async () => {
      try {
        const response = await fetch(`/api/employees/${employee.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(formData),
        })
        const result = await response.json()

        if (!response.ok) {
          toast({
            title: 'Update failed',
            description: result.error || 'Could not update employee.',
            variant: 'destructive',
          })
          return
        }

        toast({
          title: 'Employee updated',
          description: `${formData.full_name} is up to date.`,
        })
        setOpen(false)
        router.refresh()
      } catch {
        toast({
          title: 'Network error',
          description: 'Please try again.',
          variant: 'destructive',
        })
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-8">
          <Pencil className="h-3.5 w-3.5 mr-1" />
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Edit Employee</DialogTitle>
            <DialogDescription>
              Update employee details used in assignments and reports.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="flex flex-wrap items-center gap-4">
                <AvatarView
                  src={formData.avatar_url}
                  alt={`${formData.full_name || employee.email} avatar preview`}
                  size={72}
                  className="h-[72px] w-[72px] rounded-2xl border border-white bg-white object-cover shadow-sm"
                  interactive
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <Label htmlFor={`avatar-${employee.id}`} className="flex items-center gap-2 font-semibold">
                    <Camera className="h-4 w-4" />
                    Employee avatar
                  </Label>
                  <Input
                    id={`avatar-${employee.id}`}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={handleAvatarUpload}
                    className="bg-white"
                  />
                  <p className="text-xs text-muted-foreground">
                    Managers can choose a preset or upload a small image for this employee.
                  </p>
                </div>
              </div>
              <div className="mt-4">
                <AvatarPickerDialog
                  value={getAvatar3DId(formData.avatar_url)}
                  onChange={(id: Avatar3DId | null) => {
                    setFormData((current) => ({
                      ...current,
                      avatar_url: id ? toAvatar3DValue(id) : '',
                    }))
                  }}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input value={employee.email} disabled />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`name-${employee.id}`}>Full Name *</Label>
              <Input
                id={`name-${employee.id}`}
                value={formData.full_name}
                onChange={(event) => setFormData((current) => ({ ...current, full_name: event.target.value }))}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`empid-${employee.id}`}>Employee ID</Label>
              <Input
                id={`empid-${employee.id}`}
                value={formData.employee_id}
                onChange={(event) => setFormData((current) => ({ ...current, employee_id: event.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>Department</Label>
              <Select
                value={formData.department}
                onValueChange={(value) => setFormData((current) => ({ ...current, department: value }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select department" />
                </SelectTrigger>
                <SelectContent>
                  {departments.map((department) => (
                    <SelectItem key={department} value={department}>{department}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Domain</Label>
              <Select
                value={formData.domain}
                onValueChange={(value) => setFormData((current) => ({ ...current, domain: value }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {domains.map((domain) => (
                    <SelectItem key={domain} value={domain}>{domain}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save Changes'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
