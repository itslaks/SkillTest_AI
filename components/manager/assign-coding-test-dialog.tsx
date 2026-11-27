'use client'

import { useState, useTransition } from 'react'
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
import { Textarea } from '@/components/ui/textarea'
import { Spinner } from '@/components/ui/spinner'
import { useToast } from '@/hooks/use-toast'
import { assignCodingTest } from '@/lib/actions/coding-tests'
import { UserPlus, Calendar, Mail, CheckCircle2 } from 'lucide-react'

interface AssignCodingTestDialogProps {
  challenge: {
    id: string
    title: string
    slug: string
  }
}

export function AssignCodingTestDialog({ challenge }: AssignCodingTestDialogProps) {
  const [open, setOpen] = useState(false)
  const [emailsText, setEmailsText] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [isPending, startTransition] = useTransition()
  const { toast } = useToast()

  function handleAssign() {
    const emails = emailsText
      .split(/[\n,]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.length > 3 && e.includes('@'))

    if (!emails.length) {
      toast({
        title: 'Email required',
        description: 'Please enter at least one valid candidate email address.',
        variant: 'destructive',
      })
      return
    }

    startTransition(async () => {
      const res = await assignCodingTest(challenge.id, emails, dueDate || undefined)
      if (res.error) {
        toast({
          title: 'Assignment failed',
          description: res.error,
          variant: 'destructive',
        })
      } else {
        toast({
          title: 'Coding test assigned!',
          description: `Assigned "${challenge.title}" to ${res.count} candidate(s).`,
        })
        setEmailsText('')
        setDueDate('')
        setOpen(false)
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="rounded-xl border-emerald-500/30 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800">
          <UserPlus className="mr-1.5 h-3.5 w-3.5" />
          Assign
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[480px] rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-emerald-600" />
            Assign Coding Test
          </DialogTitle>
          <DialogDescription>
            Assign <strong>{challenge.title}</strong> to candidates. They will be notified and can start their test with AI-assisted guidance.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
              <Mail className="h-3.5 w-3.5 text-muted-foreground" />
              Candidate Emails (comma or newline separated)
            </Label>
            <Textarea
              placeholder="alex.chen@example.com&#10;priya.sharma@example.com&#10;candidate@company.com"
              rows={4}
              value={emailsText}
              onChange={(e) => setEmailsText(e.target.value)}
              className="font-mono text-xs rounded-xl"
            />
            <p className="text-[11px] text-muted-foreground">
              Candidates can log in with their email at <code>/login</code> via passwordless OTP.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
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

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => setOpen(false)} className="rounded-xl">
            Cancel
          </Button>
          <Button
            onClick={handleAssign}
            disabled={isPending}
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
                Confirm Assignment
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
