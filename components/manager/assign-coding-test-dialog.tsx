'use client'

import { useEffect, useState, useTransition } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import { useToast } from '@/hooks/use-toast'
import { assignCodingTest, getEmployeesForCodingAssign } from '@/lib/actions/coding-tests'
import { UserPlus, Calendar, Search, CheckCircle2, X } from 'lucide-react'

interface AssignCodingTestDialogProps {
  challenge: {
    id: string
    title: string
    slug: string
  }
}

interface Employee {
  id: string
  email: string
  full_name: string | null
  role: string
}

export function AssignCodingTestDialog({ challenge }: AssignCodingTestDialogProps) {
  const [open, setOpen] = useState(false)
  const [employees, setEmployees] = useState<Employee[]>([])
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Employee[]>([])
  const [dueDate, setDueDate] = useState('')
  const [loadingEmployees, setLoadingEmployees] = useState(false)
  const [isPending, startTransition] = useTransition()
  const { toast } = useToast()

  useEffect(() => {
    if (!open) return
    setLoadingEmployees(true)
    getEmployeesForCodingAssign()
      .then((res) => setEmployees(res.data || []))
      .finally(() => setLoadingEmployees(false))
  }, [open])

  const filtered = employees.filter((e) => {
    const q = search.toLowerCase()
    return (
      !q ||
      e.email.toLowerCase().includes(q) ||
      (e.full_name || '').toLowerCase().includes(q)
    )
  })

  function toggleEmployee(emp: Employee) {
    setSelected((prev) =>
      prev.some((s) => s.id === emp.id)
        ? prev.filter((s) => s.id !== emp.id)
        : [...prev, emp],
    )
  }

  function handleAssign() {
    if (!selected.length) {
      toast({
        title: 'No candidates selected',
        description: 'Please select at least one candidate to assign this test.',
        variant: 'destructive',
      })
      return
    }

    startTransition(async () => {
      const emails = selected.map((s) => s.email)
      const res = await assignCodingTest(challenge.id, emails, dueDate || undefined)
      if (res.error) {
        toast({
          title: 'Assignment failed',
          description: res.error,
          variant: 'destructive',
        })
      } else {
        toast({
          title: `Assigned to ${res.count ?? selected.length} candidate(s)`,
          description: `"${challenge.title}" assigned. Email notifications sent.`,
        })
        setSelected([])
        setSearch('')
        setDueDate('')
        setOpen(false)
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="rounded-xl border-emerald-500/30 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
        >
          <UserPlus className="mr-1.5 h-3.5 w-3.5" />
          Assign
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[520px] rounded-2xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-emerald-600" />
            Assign Coding Test
          </DialogTitle>
          <DialogDescription>
            Select candidates from your roster to assign <strong>{challenge.title}</strong>. They will receive an email notification.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-4 py-2">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search candidates by name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 rounded-xl"
            />
          </div>

          {/* Selected badges */}
          {selected.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selected.map((emp) => (
                <span
                  key={emp.id}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 text-xs px-2.5 py-1 font-medium"
                >
                  {emp.full_name || emp.email.split('@')[0]}
                  <button
                    type="button"
                    onClick={() => toggleEmployee(emp)}
                    className="ml-0.5 hover:text-emerald-900"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Candidate List */}
          <div className="border rounded-xl overflow-hidden">
            {loadingEmployees ? (
              <div className="flex items-center justify-center p-6 text-sm text-muted-foreground gap-2">
                <Spinner className="h-4 w-4" /> Loading candidates...
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                {search ? 'No candidates match your search.' : 'No candidates found in this organization.'}
              </div>
            ) : (
              <div className="divide-y max-h-[280px] overflow-y-auto">
                {filtered.map((emp) => {
                  const isSelected = selected.some((s) => s.id === emp.id)
                  return (
                    <button
                      key={emp.id}
                      type="button"
                      onClick={() => toggleEmployee(emp)}
                      className={`w-full text-left flex items-center gap-3 px-4 py-3 text-sm transition-colors hover:bg-muted/50 ${
                        isSelected ? 'bg-emerald-50' : ''
                      }`}
                    >
                      <div
                        className={`h-5 w-5 rounded-md border-2 flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-600'
                            : 'border-muted-foreground/30'
                        }`}
                      >
                        {isSelected && <CheckCircle2 className="h-3.5 w-3.5 text-white" />}
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-foreground truncate">
                          {emp.full_name || emp.email.split('@')[0]}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">{emp.email}</p>
                      </div>
                      <span className="ml-auto text-[10px] uppercase tracking-wide font-semibold text-muted-foreground shrink-0">
                        {emp.role}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Due Date */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
              Due Date (optional)
            </Label>
            <Input
              type="datetime-local"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="rounded-xl text-sm"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0 border-t pt-4">
          <Button variant="outline" onClick={() => setOpen(false)} className="rounded-xl">
            Cancel
          </Button>
          <Button
            onClick={handleAssign}
            disabled={isPending || selected.length === 0}
            className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {isPending ? (
              <>
                <Spinner className="mr-2 h-4 w-4" />
                Assigning...
              </>
            ) : (
              <>
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                Assign to {selected.length || ''} Candidate{selected.length !== 1 ? 's' : ''}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
