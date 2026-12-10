import { useState } from 'react';
import { CircleX } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/UnifiedDataContext';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';

export default function RefuserReception({ entree, fournisseur, date, disabled, dirty, onProcessed }) {
  const { user } = useAuth();
  const { refuserEntree } = useData();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!user?.id || !['admin', 'employe', 'user'].includes(user.role)) return null;

  async function confirmer() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = await refuserEntree(entree.id, user.id);
      setOpen(false);
      toast({
        title: updated ? 'Réception refusée' : 'Réception déjà traitée',
        description: 'Cet envoi a quitté la liste des réceptions en attente.',
      });
      onProcessed(entree.id);
    } catch (e) {
      setError(e?.message || 'Impossible de refuser cette réception. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (!busy) {
        setError('');
        setOpen(next);
      }
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="text-danger" disabled={disabled}>
          <CircleX className="mr-2 h-4 w-4" />
          Refuser la réception
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Êtes-vous sûr de vouloir refuser la réception ?</DialogTitle>
          <DialogDescription>
            L’envoi de {fournisseur} du {date} sera retiré de la liste d’attente et exclu du calcul du montant dû.
            {dirty && ' Les modifications non enregistrées de cette fiche seront abandonnées.'}
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>Annuler</Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={confirmer}>
            {busy ? 'Enregistrement…' : 'Confirmer le refus'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
