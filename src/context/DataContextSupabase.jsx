// --- AJOUTER DANS DataContextSupabase.jsx (garde le reste) ---
import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../config/supabaseClient'
import {
  assertCanMutateAcompte,
  assertCanRestoreAcompte,
} from '../utils/acompteAuditActor'
import { translateAcompteRpcError } from '../utils/acompteRpcErrors'

const DataContext = createContext()

export const DataProvider = ({ children }) => {
  const [produits, setProduits] = useState([])
  const [fournisseurs, setFournisseurs] = useState([])
  const [entrees, setEntrees] = useState([])
  const [paiements, setPaiements] = useState([])
  const [depenses, setDepenses] = useState([])
  const [depenseCategories, setDepenseCategories] = useState([])
  const [colis, setColis] = useState([])
  const [salaries, setSalaries] = useState([])
  const [acomptes, setAcomptes] = useState([])
  const [salaryHistory, setSalaryHistory] = useState([])

  useEffect(() => {
    fetchAll()
  }, [])

  async function fetchAll() {
    await Promise.all([
      fetchProduits(), 
      fetchFournisseurs(), 
      fetchEntrees(),
      fetchPaiements(),
      fetchDepenses(),
      fetchDepenseCategories(),
      fetchColis(),
      fetchSalaries(),
      fetchAcomptes(),
      fetchSalaryHistory()
    ])
  }

  async function fetchProduits() {
    const { data, error } = await supabase.from('produits').select('*').order('created_at', { ascending: false })
    if (error) console.error(error)
    else setProduits(data || [])
  }

  async function fetchFournisseurs() {
    const { data, error } = await supabase
      .from('fournisseurs')
      .select('*')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
    if (error) console.error(error)
    else setFournisseurs(data || [])
  }

  async function fetchEntrees() {
    try {
      // Récupérer toutes les entrées avec pagination pour gérer les grandes quantités
      let allEntrees = []
      let page = 0
      const pageSize = 1000
      let hasMore = true

      while (hasMore) {
        const { data, error, count } = await supabase
          .from('entrees')
          .select('id, date, paye, fournisseur_id, statut', { count: 'exact' })
          .or('statut.is.null,statut.neq.refuse')
          .order('date', { ascending: false })
          .range(page * pageSize, (page + 1) * pageSize - 1)
        
        if (error) {
          console.error('❌ Erreur fetchEntrees:', error)
          break
        }
        
        if (data && data.length > 0) {
          allEntrees = [...allEntrees, ...data]
          page++
          hasMore = data.length === pageSize && (count === null || allEntrees.length < count)
        } else {
          hasMore = false
        }
      }

      setEntrees(allEntrees)
      console.log(`✅ ${allEntrees.length} entrées chargées`)
    } catch (e) {
      console.error('❌ Erreur fetchEntrees:', e?.message || e)
      setEntrees([])
    }
  }

  async function fetchPaiements() {
    const { data, error } = await supabase
      .from('paiements')
      .select('*')
      .order('date', { ascending: false })
    if (error) console.error(error)
    else setPaiements(data || [])
  }

  async function fetchDepenses() {
    const { data, error } = await supabase
      .from('depenses')
      .select('*, depense_categories(id, nom)')
      .order('date', { ascending: false })
    if (error) console.error(error)
    else setDepenses(data || [])
  }

  // === Gestion des catégories de dépenses ===
  async function fetchDepenseCategories() {
    const { data, error } = await supabase
      .from('depense_categories')
      .select('*')
      .order('nom', { ascending: true })
    if (error) console.error(error)
    else setDepenseCategories(data || [])
  }

  async function addDepenseCategory(nom) {
    try {
      const { data, error } = await supabase
        .from('depense_categories')
        .insert([{ nom }])
        .select()
        .single()
      if (error) throw error
      await fetchDepenseCategories()
      return { success: true, data }
    } catch (e) {
      console.error('addDepenseCategory:', e)
      throw e
    }
  }

  async function deleteDepenseCategory(id) {
    try {
      // Vérifier si la catégorie est utilisée
      const { count } = await supabase
        .from('depenses')
        .select('id', { count: 'exact', head: true })
        .eq('categorie_id', id)
      
      if (count > 0) {
        throw new Error(`Cette catégorie est utilisée par ${count} dépense(s). Suppression impossible.`)
      }

      const { error } = await supabase
        .from('depense_categories')
        .delete()
        .eq('id', id)
      
      if (error) throw error
      await fetchDepenseCategories()
      return { success: true }
    } catch (e) {
      console.error('deleteDepenseCategory:', e)
      throw e
    }
  }

  // === Petits create simples (déjà utiles ailleurs) ===
  async function addProduit(nom, reference, prix_achat) {
    const { error } = await supabase.from('produits').insert([{ nom, reference, prix_achat }])
    if (error) return console.error(error)
    fetchProduits()
  }
  async function addFournisseur(nom, contact, adresse) {
    const { error } = await supabase.from('fournisseurs').insert([{ nom, contact, adresse }])
    if (error) return console.error(error)
    fetchFournisseurs()
  }

  async function deleteFournisseur(id) {
    try {
      const { error: fournisseurError } = await supabase
        .from('fournisseurs')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', id)
      if (fournisseurError) throw fournisseurError

      const { error: compteError } = await supabase
        .from('comptes')
        .update({ active: false })
        .eq('fournisseur_id', id)
      if (compteError) throw compteError

      await fetchFournisseurs()
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur deleteFournisseur:', e?.message || e)
      throw e
    }
  }

  async function restoreFournisseur(id) {
    try {
      const { error: fournisseurError } = await supabase
        .from('fournisseurs')
        .update({ deleted_at: null })
        .eq('id', id)
      if (fournisseurError) throw fournisseurError

      const { error: compteError } = await supabase
        .from('comptes')
        .update({ active: true })
        .eq('fournisseur_id', id)
      if (compteError) throw compteError

      await fetchFournisseurs()
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur restoreFournisseur:', e?.message || e)
      throw e
    }
  }

  // === Gestion des paiements ===
  async function addPaiement(fournisseur_id, montant, date, description) {
    try {
      console.log('💰 Ajout paiement:', { fournisseur_id, montant, date, description })
      
      // S'assurer que la date est au format YYYY-MM-DD
      const dateFormatted = date ? date.split('T')[0] : new Date().toISOString().split('T')[0]
      
      const { error } = await supabase
        .from('paiements')
        .insert([{
          fournisseur_id,
          montant: parseFloat(montant),
          date: dateFormatted,
          description: description || ''
        }])
      
      if (error) throw error
      
      console.log('✅ Paiement ajouté avec succès')
      
      // Rafraîchir les paiements et les entrées (pour recalculer les soldes)
      await Promise.all([
        fetchPaiements(),
        fetchEntrees()
      ])
      
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur addPaiement:', e?.message || e)
      throw e
    }
  }

  async function deletePaiement(id) {
    try {
      console.log('🗑️ Suppression paiement:', id)
      const { error } = await supabase
        .from('paiements')
        .delete()
        .eq('id', id)
      if (error) throw error
      console.log('✅ Paiement supprimé:', id)
      
      // Rafraîchir les paiements et les entrées
      await Promise.all([
        fetchPaiements(),
        fetchEntrees()
      ])
      
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur deletePaiement:', e?.message || e)
      throw e
    }
  }
  async function addDepense(nom, montant, description, date) {
    try {
      // Le trigger SQL va créer/rattacher automatiquement la catégorie si nécessaire
      const { error } = await supabase
        .from('depenses')
        .insert([{ nom, montant, description: description || '', date }])
      if (error) throw error
      await fetchDepenses()
      await fetchDepenseCategories() // Rafraîchir les catégories au cas où une nouvelle a été créée
      return { success: true }
    } catch (e) {
      console.error('addDepense:', e)
      throw e
    }
  }

  // Mise à jour dépense
  async function updateDepense(id, { nom, montant, description, date }) {
    try {
      // Le trigger SQL va créer/rattacher automatiquement la catégorie si nécessaire
      const { error } = await supabase
        .from('depenses')
        .update({ nom, montant, description: description || '', date })
        .eq('id', id)
      if (error) throw error
      await fetchDepenses()
      await fetchDepenseCategories() // Rafraîchir les catégories au cas où une nouvelle a été créée
      return { success: true }
    } catch (e) {
      console.error('updateDepense:', e)
      throw e
    }
  }

  // Suppression dépense
  async function deleteDepense(id) {
    try {
      console.log('🗑️ Suppression dépense:', id)
      const { error } = await supabase
        .from('depenses')
        .delete()
        .eq('id', id)
      if (error) throw error
      console.log('✅ Dépense supprimée:', id)
      await fetchDepenses()
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur deleteDepense:', e?.message || e)
      throw e
    }
  }

  // ========== COLIS ==========
  async function fetchColis() {
    try {
      const { data, error } = await supabase
        .from('colis')
        .select('*')
        .order('date', { ascending: false })
      if (error) throw error
      setColis(data || [])
    } catch (e) {
      console.error('❌ Erreur fetchColis:', e?.message || e)
    }
  }

  async function addColis(nombre, date, description) {
    try {
      const { error } = await supabase
        .from('colis')
        .insert([{ nombre, date, description: description || '' }])
      if (error) throw error
      await fetchColis()
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur addColis:', e?.message || e)
      throw e
    }
  }

  async function updateColis(id, { nombre, date, description }) {
    try {
      const { error } = await supabase
        .from('colis')
        .update({ nombre, date, description: description || '' })
        .eq('id', id)
      if (error) throw error
      await fetchColis()
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur updateColis:', e?.message || e)
      throw e
    }
  }

  async function deleteColis(id) {
    try {
      const { error } = await supabase
        .from('colis')
        .delete()
        .eq('id', id)
      if (error) throw error
      await fetchColis()
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur deleteColis:', e?.message || e)
      throw e
    }
  }

  // ========== SALARIES ==========
  async function fetchSalaries() {
    try {
      const { data, error } = await supabase
        .from('salaries')
        .select('*')
        .order('created_at', { ascending: false })
      if (error) throw error
      setSalaries(data || [])
    } catch (e) {
      console.error('❌ Erreur fetchSalaries:', e?.message || e)
    }
  }

  async function addSalary(nom, salaire_mensuel, contact, poste) {
    try {
      const { error } = await supabase
        .from('salaries')
        .insert([{ nom, salaire_mensuel: parseFloat(salaire_mensuel), contact: contact || '', poste: poste || '' }])
      if (error) throw error
      await fetchSalaries()
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur addSalary:', e?.message || e)
      throw e
    }
  }

  async function updateSalary(id, { nom, salaire_mensuel, contact, poste }) {
    try {
      const { error } = await supabase
        .from('salaries')
        .update({ nom, salaire_mensuel: parseFloat(salaire_mensuel), contact: contact || '', poste: poste || '' })
        .eq('id', id)
      if (error) throw error
      await fetchSalaries()
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur updateSalary:', e?.message || e)
      throw e
    }
  }

  async function deleteSalary(id) {
    try {
      const { error } = await supabase
        .from('salaries')
        .delete()
        .eq('id', id)
      if (error) throw error
      await fetchSalaries()
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur deleteSalary:', e?.message || e)
      throw e
    }
  }

  // ========== ACOMPTES ==========
  async function fetchAcomptes() {
    try {
      const { data, error } = await supabase
        .from('acomptes')
        .select('*')
        .is('deleted_at', null)
        .order('date', { ascending: false })
      if (error) throw error
      setAcomptes(data || [])
    } catch (e) {
      console.error('❌ Erreur fetchAcomptes:', e?.message || e)
    }
  }

  /**
   * Création via RPC create_acompte (pas d'INSERT direct).
   * @param {object} actor — buildAcompteAuditActor(user)
   */
  async function addAcompte(salary_id, montant, date, description, actor) {
    try {
      assertCanMutateAcompte(actor)
      const dateFormatted = date ? String(date).split('T')[0] : null
      if (!dateFormatted) {
        throw new Error('Date invalide : la date est obligatoire.')
      }

      const { data, error } = await supabase.rpc('create_acompte', {
        p_salary_id: salary_id,
        p_montant: parseFloat(montant),
        p_date: dateFormatted,
        p_description: description || '',
        p_actor_account_id: actor.account_id,
        p_actor_username: actor.username,
        p_actor_name: actor.name,
        p_actor_role: actor.role,
      })
      if (error) throw new Error(translateAcompteRpcError(error))

      await fetchAcomptes()
      return { success: true, data }
    } catch (e) {
      const message = translateAcompteRpcError(e)
      console.error('❌ Erreur addAcompte:', message)
      throw new Error(message)
    }
  }

  /**
   * Soft delete via RPC soft_delete_acompte (pas d'UPDATE/DELETE direct).
   * Horodatage officiel = now() PostgreSQL côté RPC.
   */
  async function deleteAcompte(id, reason, actor) {
    try {
      assertCanMutateAcompte(actor)
      const motif = String(reason || '').trim()
      if (!motif) {
        throw new Error('Le motif de la suppression est obligatoire.')
      }

      const { data, error } = await supabase.rpc('soft_delete_acompte', {
        p_acompte_id: id,
        p_actor_account_id: actor.account_id,
        p_actor_username: actor.username,
        p_actor_name: actor.name,
        p_actor_role: actor.role,
        p_reason: motif,
      })
      if (error) throw new Error(translateAcompteRpcError(error))

      await fetchAcomptes()
      return { success: true, data }
    } catch (e) {
      const message = translateAcompteRpcError(e)
      console.error('❌ Erreur deleteAcompte:', message)
      throw new Error(message)
    }
  }

  /** Restauration admin via RPC restore_acompte */
  async function restoreAcompte(id, actor) {
    try {
      assertCanRestoreAcompte(actor)

      const { data, error } = await supabase.rpc('restore_acompte', {
        p_acompte_id: id,
        p_actor_account_id: actor.account_id,
        p_actor_username: actor.username,
        p_actor_name: actor.name,
        p_actor_role: actor.role,
      })
      if (error) throw new Error(translateAcompteRpcError(error))

      await fetchAcomptes()
      return { success: true, data }
    } catch (e) {
      const message = translateAcompteRpcError(e)
      console.error('❌ Erreur restoreAcompte:', message)
      throw new Error(message)
    }
  }

  /**
   * Journal admin via RPC fetch_acompte_audit_logs.
   * @param {object} filters
   * @param {object} actor — rôle admin requis (falsifiable sans Auth JWT)
   */
  async function fetchAcompteAuditLogs(filters = {}, actor) {
    try {
      assertCanRestoreAcompte(actor) // admin only (même règle que le journal)

      const {
        limit = 50,
        offset = 0,
        action = null,
        actorUsername = null,
        salaryId = null,
        dateFrom = null,
        dateTo = null,
        deletedOnly = false,
      } = filters

      const { data, error } = await supabase.rpc('fetch_acompte_audit_logs', {
        p_caller_role: actor.role,
        p_limit: limit,
        p_offset: offset,
        p_action: action,
        p_actor_username: actorUsername,
        p_salary_id: salaryId,
        p_date_from: dateFrom,
        p_date_to: dateTo,
        p_deleted_only: deletedOnly,
      })
      if (error) throw new Error(translateAcompteRpcError(error))
      return { success: true, data: data || [] }
    } catch (e) {
      const message = translateAcompteRpcError(e)
      console.error('❌ Erreur fetchAcompteAuditLogs:', message)
      throw new Error(message)
    }
  }

  function getCurrentMonth() {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    return `${year}-${month}`
  }

  function getPreviousMonth() {
    const d = new Date()
    d.setDate(0) // dernier jour du mois précédent
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    return `${year}-${month}`
  }

  function getAcompteMoisKey(a) {
    return a.mois_annee || (a.date ? String(a.date).substring(0, 7) : '')
  }

  /**
   * Clôture un mois : enregistre un snapshot dans salary_history.
   * Les acomptes restent TOUJOURS en base (aucune suppression / soft-delete).
   * @param {string|null} moisAnnee - YYYY-MM ; par défaut mois précédent si jour=1, sinon mois courant
   */
  async function resetAllAcomptes(moisAnnee = null) {
    try {
      const today = new Date()
      const mois = moisAnnee || (today.getDate() === 1 ? getPreviousMonth() : getCurrentMonth())

      // Charger acomptes actifs (non soft-supprimés individuellement)
      const { data: allAcomptes, error: acompteErr } = await supabase
        .from('acomptes')
        .select('*')
        .is('deleted_at', null)
      if (acompteErr) throw acompteErr

      const { data: allSalaries, error: salaryErr } = await supabase
        .from('salaries')
        .select('*')
      if (salaryErr) throw salaryErr

      const acomptesMois = (allAcomptes || []).filter((a) => getAcompteMoisKey(a) === mois)
      let count = 0
      let total = 0

      for (const salary of allSalaries || []) {
        const salaryAcomptes = acomptesMois.filter((a) => a.salary_id === salary.id)
        const totalAcomptes = salaryAcomptes.reduce((sum, a) => sum + (parseFloat(a.montant) || 0), 0)
        const salaireMensuel = parseFloat(salary.salaire_mensuel) || 0
        const soldeRestant = salaireMensuel - totalAcomptes

        count += salaryAcomptes.length
        total += totalAcomptes

        const { error: histErr } = await supabase
          .from('salary_history')
          .upsert(
            {
              salary_id: salary.id,
              mois_annee: mois,
              salaire_mensuel: salaireMensuel,
              total_acomptes: totalAcomptes,
              solde_restant: soldeRestant,
              nom: salary.nom,
            },
            { onConflict: 'salary_id,mois_annee' }
          )
        if (histErr) throw histErr
      }

      await fetchAcomptes()
      await fetchSalaryHistory()
      return { success: true, mois_annee: mois, count, total, batch: mois }
    } catch (e) {
      console.error('❌ Erreur resetAllAcomptes:', e?.message || e)
      throw e
    }
  }

  /** Annule une clôture : retire le snapshot salary_history du mois (les acomptes restent). */
  async function undoResetAcomptes(moisAnnee) {
    try {
      if (!moisAnnee) return { success: false }
      const { error } = await supabase
        .from('salary_history')
        .delete()
        .eq('mois_annee', moisAnnee)
      if (error) throw error
      await fetchSalaryHistory()
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur undoResetAcomptes:', e?.message || e)
      throw e
    }
  }

  // ========== SALARY HISTORY ==========
  async function fetchSalaryHistory(salaryId = null) {
    try {
      let query = supabase
        .from('salary_history')
        .select('*')
        .order('mois_annee', { ascending: false })
      
      if (salaryId) {
        query = query.eq('salary_id', salaryId)
      }
      
      const { data, error } = await query
      if (error) throw error
      setSalaryHistory(data || [])
      return data || []
    } catch (e) {
      console.error('❌ Erreur fetchSalaryHistory:', e?.message || e)
      setSalaryHistory([])
      return []
    }
  }

  // Mise à jour produit
  async function updateProduit(id, { nom, reference, prix_achat }) {
    try {
      const { error } = await supabase
        .from('produits')
        .update({ nom, reference, prix_achat })
        .eq('id', id)
      if (error) throw error
      await fetchProduits()
      return { success: true }
    } catch (e) {
      console.error('updateProduit:', e)
      return { success: false, error: e?.message }
    }
  }

  // Suppression produit
  async function deleteProduit(id) {
    try {
      console.log('🗑️ Suppression produit:', id)
      const { error } = await supabase
        .from('produits')
        .delete()
        .eq('id', id)
      if (error) throw error
      console.log('✅ Produit supprimé:', id)
      await fetchProduits()
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur deleteProduit:', e?.message || e)
      throw e
    }
  }

  // === NOUVEAU : lire les lignes d’une entrée ===
  async function fetchEntreeDetails(entreeId) {
    const { data, error } = await supabase
      .from('entree_lignes')
      .select(`
        id, quantite, quantite_recue, created_at,
        produit_id ( id, nom, reference, prix_achat ),
        variante_id ( id, taille, couleur, modele, quantite )
      `)
      .eq('entree_id', entreeId)
    if (error) {
      console.error('fetchEntreeDetails:', error)
      return []
    }
    return data || []
  }

  // === NOUVEAU : créer une entrée + TOUTES ses lignes ===
  /**
   * payload = {
   *   date: '2025-10-28',
   *   fournisseur_id: 'uuid-fournisseur',
   *   paye: false,
   *   lignes: [
   *     { produit_id: 'uuid_produit' , quantite: 5 },
   *     { variante_id: 'uuid_variante', quantite: 8 }
   *   ]
   * }
   */
  async function addEntreeWithLines(payload) {
    const { date, fournisseur_id, paye = false, lignes = [], created_by } = payload || {}

    if (!date || !fournisseur_id) throw new Error('date et fournisseur_id sont obligatoires')
    if (!Array.isArray(lignes) || lignes.length === 0) throw new Error('ajoute au moins une ligne')

    for (const l of lignes) {
      if (!l.quantite || l.quantite <= 0) throw new Error('quantite > 0 requise')
      if (!l.produit_id && !l.variante_id) throw new Error('produit_id OU variante_id requis')
    }

    // 1) créer l'entrée
    const { data: entreeRow, error: e1 } = await supabase
      .from('entrees')
      .insert([{
        date,
        fournisseur_id,
        paye,
        statut: 'en_attente',
        created_by: created_by || null,
      }])
      .select('id')
      .single()
    if (e1) throw e1
    const entree_id = entreeRow.id

    // 2) insérer toutes les lignes
    const rows = lignes.map(l => ({
      entree_id,
      produit_id: l.produit_id || null,
      variante_id: l.variante_id || null,
      quantite: l.quantite,
    }))
    const { error: e2 } = await supabase.from('entree_lignes').insert(rows)
    if (e2) throw e2

    // 3) (optionnel) maj stock variantes si tu utilises variantes.quantite
    const onlyVar = lignes.filter(l => l.variante_id)
    for (const v of onlyVar) {
      const { data: row, error: e3 } = await supabase
        .from('variantes')
        .select('id, quantite')
        .eq('id', v.variante_id)
        .single()
      if (e3) { console.error(e3); continue }
      const { error: e4 } = await supabase
        .from('variantes')
        .update({ quantite: (row?.quantite || 0) + v.quantite })
        .eq('id', v.variante_id)
      if (e4) console.error(e4)
    }

    // 4) refresh
    await fetchEntrees()
    return { entree_id, lignes_count: rows.length }
  }

  // ========== PRODUIT ↔ FOURNISSEUR ==========
  async function fetchProduitsAssignes(fournisseurId) {
    try {
      const { data, error } = await supabase
        .from('produit_fournisseur')
        .select(`
          id,
          produit_id,
          fournisseur_id,
          created_at,
          produits ( id, nom, reference, prix_achat, created_at, updated_at )
        `)
        .eq('fournisseur_id', fournisseurId)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data || []).map((row) => ({
        ...(row.produits || {}),
        assignation_id: row.id,
        produit_id: row.produit_id,
        fournisseur_id: row.fournisseur_id,
        assignation_created_at: row.created_at,
      }))
    } catch (e) {
      console.error('❌ Erreur fetchProduitsAssignes:', e?.message || e)
      throw e
    }
  }

  async function fetchAssignations() {
    try {
      const { data, error } = await supabase
        .from('produit_fournisseur')
        .select('*')
        .order('created_at', { ascending: false })
      if (error) throw error
      return data || []
    } catch (e) {
      console.error('❌ Erreur fetchAssignations:', e?.message || e)
      throw e
    }
  }

  async function assignProduit(produitId, fournisseurId) {
    try {
      const { error } = await supabase
        .from('produit_fournisseur')
        .insert([{ produit_id: produitId, fournisseur_id: fournisseurId }])
      if (error) throw error
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur assignProduit:', e?.message || e)
      throw e
    }
  }

  async function unassignProduit(produitId, fournisseurId) {
    try {
      const { error } = await supabase
        .from('produit_fournisseur')
        .delete()
        .eq('produit_id', produitId)
        .eq('fournisseur_id', fournisseurId)
      if (error) throw error
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur unassignProduit:', e?.message || e)
      throw e
    }
  }

  // ========== VALIDATION ENTRÉES / NOTIFICATIONS ==========
  async function fetchEntreesEnAttente() {
    try {
      const { data, error } = await supabase
        .from('entrees')
        .select('*, fournisseurs ( id, nom )')
        .eq('statut', 'en_attente')
        .order('date', { ascending: false })
      if (error) throw error
      return data || []
    } catch (e) {
      console.error('❌ Erreur fetchEntreesEnAttente:', e?.message || e)
      throw e
    }
  }

  async function fetchEntreesValidees() {
    try {
      let allEntrees = []
      let page = 0
      const pageSize = 100
      let hasMore = true

      while (hasMore) {
        const { data, error, count } = await supabase
          .from('entrees')
          .select(
            `
            id, date, statut, paye, fournisseur_id,
            fournisseurs ( id, nom ),
            entree_lignes (
              id, quantite, quantite_recue,
              produit_id ( id, nom, reference, prix_achat )
            )
          `,
            { count: 'exact' }
          )
          .in('statut', ['valide', 'litige'])
          .order('date', { ascending: false })
          .range(page * pageSize, (page + 1) * pageSize - 1)

        if (error) throw error

        if (data && data.length > 0) {
          allEntrees = [...allEntrees, ...data]
          page++
          hasMore = data.length === pageSize && (count === null || allEntrees.length < count)
        } else {
          hasMore = false
        }
      }

      return allEntrees.map((entree) => ({
        entree_id: entree.id,
        date: entree.date,
        statut: entree.statut,
        paye: Boolean(entree.paye),
        fournisseur_id: entree.fournisseur_id,
        fournisseur_nom: entree.fournisseurs?.nom || '',
        lignes: (entree.entree_lignes || []).map((ligne) => ({
          ligne_id: ligne.id,
          produit_id: ligne.produit_id?.id ?? ligne.produit_id,
          reference: ligne.produit_id?.reference || '',
          produit_nom: ligne.produit_id?.nom || 'Produit',
          prix_achat: parseFloat(ligne.produit_id?.prix_achat) || 0,
          quantite: parseInt(ligne.quantite, 10) || 0,
          quantite_recue: ligne.quantite_recue != null ? parseInt(ligne.quantite_recue, 10) || 0 : 0,
        })),
      }))
    } catch (e) {
      console.error('❌ Erreur fetchEntreesValidees:', e?.message || e)
      throw e
    }
  }

  async function updateEntreeLigne(ligneId, { quantite, quantite_recue }) {
    try {
      const payload = {}
      if (quantite != null) payload.quantite = parseInt(quantite, 10) || 0
      if (quantite_recue != null) payload.quantite_recue = parseInt(quantite_recue, 10) || 0

      const { error } = await supabase
        .from('entree_lignes')
        .update(payload)
        .eq('id', ligneId)
      if (error) throw error
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur updateEntreeLigne:', e?.message || e)
      throw e
    }
  }

  async function addEntreeLigne(entreeId, { produit_id, quantite, quantite_recue }) {
    try {
      const { data, error } = await supabase
        .from('entree_lignes')
        .insert([{
          entree_id: entreeId,
          produit_id,
          variante_id: null,
          quantite: parseInt(quantite, 10) || 0,
          quantite_recue: quantite_recue != null ? parseInt(quantite_recue, 10) || 0 : null,
        }])
        .select('id')
        .single()
      if (error) throw error
      return { success: true, ligne_id: data?.id }
    } catch (e) {
      console.error('❌ Erreur addEntreeLigne:', e?.message || e)
      throw e
    }
  }

  async function deleteEntreeLigne(ligneId) {
    try {
      const { error } = await supabase
        .from('entree_lignes')
        .delete()
        .eq('id', ligneId)
      if (error) throw error
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur deleteEntreeLigne:', e?.message || e)
      throw e
    }
  }

  async function fetchEntreeLignesDetail(entreeId) {
    try {
      const { data, error } = await supabase
        .from('v_entree_lignes_detail')
        .select('*')
        .eq('entree_id', entreeId)
        .order('ligne_id', { ascending: true })
      if (error) throw error
      return data || []
    } catch (e) {
      console.error('❌ Erreur fetchEntreeLignesDetail:', e?.message || e)
      throw e
    }
  }

  async function fetchEnvoisFournisseur(fournisseurId) {
    try {
      let allRows = []
      let page = 0
      const pageSize = 1000
      let hasMore = true

      while (hasMore) {
        const { data, error, count } = await supabase
          .from('v_entree_lignes_detail')
          .select(
            'entree_id, entree_date, statut, produit_id, produit_resolu_id, produit_nom, qte_envoyee, qte_recue, qte_manquante, valeur_envoyee, valeur_manquante',
            { count: 'exact' }
          )
          .eq('fournisseur_id', fournisseurId)
          .range(page * pageSize, (page + 1) * pageSize - 1)

        if (error) throw error

        if (data && data.length > 0) {
          allRows = [...allRows, ...data]
          page++
          hasMore = data.length === pageSize && (count === null || allRows.length < count)
        } else {
          hasMore = false
        }
      }

      const produitRefMap = new Map(
        (produits || []).map((p) => [p.id, p.reference || ''])
      )

      const byEntree = new Map()

      for (const row of allRows) {
        const entreeId = row.entree_id
        if (!byEntree.has(entreeId)) {
          byEntree.set(entreeId, {
            entree_id: entreeId,
            date_envoi: row.entree_date,
            statut: row.statut,
            lignes: [],
          })
        }

        const produitId = row.produit_resolu_id ?? row.produit_id
        byEntree.get(entreeId).lignes.push({
          reference: produitRefMap.get(produitId) || '',
          produit_nom: row.produit_nom || '',
          qte_envoyee: parseInt(row.qte_envoyee, 10) || 0,
          qte_recue: parseInt(row.qte_recue, 10) || 0,
          qte_manquante: parseInt(row.qte_manquante, 10) || 0,
          valeur_envoyee: parseFloat(row.valeur_envoyee) || 0,
          valeur_manquante: parseFloat(row.valeur_manquante) || 0,
        })
      }

      const envois = Array.from(byEntree.values())
      envois.sort((a, b) => {
        const dateA = a.date_envoi || ''
        const dateB = b.date_envoi || ''
        if (dateA !== dateB) return dateB.localeCompare(dateA)
        return String(b.entree_id).localeCompare(String(a.entree_id))
      })

      return envois
    } catch (e) {
      console.error('❌ Erreur fetchEnvoisFournisseur:', e?.message || e)
      throw e
    }
  }

  function buildLigneSignature(lignes, getProduitId, getQuantite) {
    return (lignes || [])
      .map((l) => {
        const produitId = getProduitId(l)
        const quantite = parseInt(getQuantite(l), 10) || 0
        return `${String(produitId)}:${quantite}`
      })
      .sort()
      .join('|')
  }

  async function findEnvoiDoublon(fournisseurId, lignes) {
    try {
      if (!fournisseurId || !lignes?.length) return null

      const inputSignature = buildLigneSignature(
        lignes,
        (l) => l.produit_id ?? l.produitId,
        (l) => l.quantite ?? l.qte_envoyee ?? 0
      )

      let allRows = []
      let page = 0
      const pageSize = 1000
      let hasMore = true

      while (hasMore) {
        const { data, error, count } = await supabase
          .from('v_entree_lignes_detail')
          .select(
            'entree_id, entree_date, statut, produit_id, produit_resolu_id, qte_envoyee, valeur_envoyee',
            { count: 'exact' }
          )
          .eq('fournisseur_id', fournisseurId)
          .range(page * pageSize, (page + 1) * pageSize - 1)

        if (error) throw error

        if (data && data.length > 0) {
          allRows = [...allRows, ...data]
          page++
          hasMore = data.length === pageSize && (count === null || allRows.length < count)
        } else {
          hasMore = false
        }
      }

      const byEntree = new Map()

      for (const row of allRows) {
        const entreeId = row.entree_id
        if (!byEntree.has(entreeId)) {
          byEntree.set(entreeId, {
            entree_id: entreeId,
            date_envoi: row.entree_date,
            statut: row.statut,
            lignes: [],
          })
        }
        byEntree.get(entreeId).lignes.push({
          produit_id: row.produit_resolu_id ?? row.produit_id,
          qte_envoyee: parseInt(row.qte_envoyee, 10) || 0,
          valeur_envoyee: parseFloat(row.valeur_envoyee) || 0,
        })
      }

      const envois = Array.from(byEntree.values()).map((envoi) => ({
        entree_id: envoi.entree_id,
        date_envoi: envoi.date_envoi,
        statut: envoi.statut,
        signature: buildLigneSignature(
          envoi.lignes,
          (l) => l.produit_id,
          (l) => l.qte_envoyee
        ),
        valeur_totale: envoi.lignes.reduce((sum, l) => sum + l.valeur_envoyee, 0),
      }))

      envois.sort((a, b) => {
        const aPending = a.statut === 'en_attente' ? 0 : 1
        const bPending = b.statut === 'en_attente' ? 0 : 1
        if (aPending !== bPending) return aPending - bPending
        const dateA = a.date_envoi || ''
        const dateB = b.date_envoi || ''
        return dateB.localeCompare(dateA)
      })

      const match = envois.find((e) => e.signature === inputSignature)
      if (!match) return null

      return {
        entree_id: match.entree_id,
        date_envoi: match.date_envoi,
        valeur_totale: match.valeur_totale,
      }
    } catch (e) {
      console.error('❌ Erreur findEnvoiDoublon:', e?.message || e)
      throw e
    }
  }

  async function refuserEntree(entreeId, actorId) {
    const { data, error } = await supabase
      .from('entrees')
      .update({ statut: 'refuse', refused_by: actorId })
      .eq('id', entreeId)
      .eq('statut', 'en_attente')
      .select('id')
      .maybeSingle()
    if (error) throw error
    await fetchEntrees()
    return Boolean(data)
  }

  async function validateEntree({ entreeId, fournisseurId, lignesRecues, validatedBy }) {
    try {
      const lignesDetail = await fetchEntreeLignesDetail(entreeId)
      const recuMap = new Map()

      for (const lr of lignesRecues || []) {
        const ligneId = lr.ligne_id ?? lr.ligneId ?? lr.id
        const qteRecue = lr.quantite_recue ?? lr.quantiteRecue ?? lr.quantite ?? 0
        if (ligneId) recuMap.set(ligneId, parseInt(qteRecue, 10) || 0)
      }

      let totalManquePaires = 0
      let totalManqueValeur = 0
      const manquesRefs = []

      for (const ligne of lignesDetail) {
        const qteEnvoyee = parseInt(ligne.qte_envoyee, 10) || 0
        const qteRecue = recuMap.has(ligne.ligne_id)
          ? recuMap.get(ligne.ligne_id)
          : 0
        const prixAchat = parseFloat(ligne.prix_achat) || 0
        const manque = Math.max(qteEnvoyee - qteRecue, 0)

        const { error: ligneError } = await supabase
          .from('entree_lignes')
          .update({ quantite_recue: qteRecue })
          .eq('id', ligne.ligne_id)
        if (ligneError) throw ligneError

        if (manque > 0) {
          totalManquePaires += manque
          totalManqueValeur += manque * prixAchat
          manquesRefs.push(`${ligne.produit_nom || 'Produit'} (−${manque})`)
        }
      }

      const statut = totalManquePaires > 0 ? 'litige' : 'valide'
      const { data: updatedEntree, error: entreeError } = await supabase
        .from('entrees')
        .update({
          statut,
          validated_at: new Date().toISOString(),
          validated_by: validatedBy || null,
        })
        .eq('id', entreeId)
        .eq('statut', 'en_attente')
        .select('id')
        .maybeSingle()
      if (entreeError) throw entreeError
      if (!updatedEntree) throw new Error('Cette réception a déjà été traitée.')

      if (totalManquePaires > 0 && fournisseurId) {
        const { error: notifError } = await supabase
          .from('notifications')
          .insert([{
            fournisseur_id: fournisseurId,
            entree_id: entreeId,
            type: 'manque',
            message: `Manques constatés : ${manquesRefs.join(', ')}`,
            montant_manque: totalManqueValeur,
            paires_manquantes: totalManquePaires,
            lu: false,
          }])
        if (notifError) throw notifError
      }

      await fetchEntrees()
      return { statut, totalManquePaires, totalManqueValeur }
    } catch (e) {
      console.error('❌ Erreur validateEntree:', e?.message || e)
      throw e
    }
  }

  async function fetchNotifications(fournisseurId) {
    try {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('fournisseur_id', fournisseurId)
        .order('created_at', { ascending: false })
      if (error) throw error
      return data || []
    } catch (e) {
      console.error('❌ Erreur fetchNotifications:', e?.message || e)
      throw e
    }
  }

  async function markNotificationRead(id) {
    try {
      const { error } = await supabase
        .from('notifications')
        .update({ lu: true })
        .eq('id', id)
      if (error) throw error
      return { success: true }
    } catch (e) {
      console.error('❌ Erreur markNotificationRead:', e?.message || e)
      throw e
    }
  }

  async function fetchFournisseurDashboard(fournisseurId) {
    try {
      const { data, error } = await supabase
        .from('v_fournisseur_dashboard')
        .select('*')
        .eq('fournisseur_id', fournisseurId)
        .single()
      if (error) throw error
      return data
    } catch (e) {
      console.error('❌ Erreur fetchFournisseurDashboard:', e?.message || e)
      throw e
    }
  }

  async function createCompte({ username, password, nom, role, fournisseur_id }) {
    try {
      const { data, error } = await supabase
        .from('comptes')
        .insert([{
          username,
          password,
          nom,
          role,
          fournisseur_id: fournisseur_id ?? null,
          active: true,
        }])
        .select('id, username, nom, role, fournisseur_id, active')
        .single()
      if (error) throw error
      return { success: true, data }
    } catch (e) {
      console.error('❌ Erreur createCompte:', e?.message || e)
      throw e
    }
  }

  return (
    <DataContext.Provider
      value={{
        // supabase client
        supabase,
        // states
        produits, fournisseurs, entrees, paiements, depenses, depenseCategories, colis, salaries, acomptes, salaryHistory,
        // reads
        fetchAll, fetchProduits, fetchFournisseurs, fetchEntrees, fetchPaiements, fetchDepenses, fetchDepenseCategories, fetchEntreeDetails, fetchColis, fetchSalaries, fetchAcomptes, fetchSalaryHistory,
        fetchProduitsAssignes, fetchAssignations,
        fetchEntreesEnAttente, fetchEntreesValidees, fetchEntreeLignesDetail, fetchEnvoisFournisseur, findEnvoiDoublon, fetchNotifications, fetchFournisseurDashboard,
        // writes
        addProduit, updateProduit, deleteProduit, addFournisseur, deleteFournisseur, restoreFournisseur,
        addPaiement, deletePaiement,
        addDepense, updateDepense, deleteDepense,
        addDepenseCategory, deleteDepenseCategory,
        addEntreeWithLines,
        updateEntreeLigne, addEntreeLigne, deleteEntreeLigne,
        assignProduit, unassignProduit, validateEntree, refuserEntree, markNotificationRead, createCompte,
        addColis, updateColis, deleteColis,
        addSalary, updateSalary, deleteSalary,
        addAcompte, deleteAcompte, restoreAcompte, fetchAcompteAuditLogs,
        resetAllAcomptes, undoResetAcomptes,
        resetMonthlySalaries: resetAllAcomptes,
        getCurrentMonth, getPreviousMonth,
      }}
    >
      {children}
    </DataContext.Provider>
  )
}

export const useData = () => useContext(DataContext)
