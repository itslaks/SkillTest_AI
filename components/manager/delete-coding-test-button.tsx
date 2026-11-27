'use client'

import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Spinner } from '@/components/ui/spinner'
import { useToast } from '@/hooks/use-toast'
import { deleteCodingTest } from '@/lib/actions/coding-tests'
import { Trash2 } from 'lucide-react'

export function DeleteCodingTestButton({ challengeId, title }: { challengeId: string; title: string }) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()
  const { toast } = useToast()

  function handleDelete() {
    startTransition(async () => {
      const res = await deleteCodingTest(challengeId)
      if (res.error) {
        toast({
          title: 'Error deleting',
          description: res.error,
          variant: 'destructive',
        })
      } else {
        toast({
          title: 'Challenge deleted',
          description: `Deleted "${title}" successfully.`,
        })
        setOpen(false)
      }
    })
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-red-600 rounded-lg">
          <Trash2 className="h-4 w-4" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="rounded-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete "{title}"?</AlertDialogTitle>
          <AlertDialogDescription>
            This will permanently remove this coding challenge, its public and hidden test cases, and candidate assignments.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleDelete}
            disabled={isPending}
            className="rounded-xl bg-red-600 hover:bg-red-700 text-white"
          >
            {isPending ? <Spinner className="h-4 w-4 mr-2" /> : null}
            Delete Test
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
