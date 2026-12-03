import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/AppError';
import { optionalText, optionalUuid } from '../../utils/schemas';

/**
 * Destinataire d'une sortie ou d'une affectation : un agent, un département, un service
 * ou un lieu (bureau, salle, site). Le rattachement est toujours relu en base (jamais
 * repris du client) et aboutit à un département : le « fait » du plan d'affectation en dépend.
 */
/**
 * Nom d'une structure précédé de son niveau, sans doublon : « Service Paie », mais
 * « Service Réseaux et Télécoms » reste tel quel s'il commence déjà par « Service ».
 */
export function orgName(kind: 'Service' | 'Département', name: string) {
  return name.toLowerCase().startsWith(kind.toLowerCase()) ? name : `${kind} ${name}`;
}

export const TARGETS = ['AGENT', 'DEPARTEMENT', 'SERVICE', 'LIEU'] as const;
export type Target = (typeof TARGETS)[number];

export const targetFields = {
  target: z.enum(TARGETS, { message: 'Destinataire invalide' }).default('AGENT'),
  beneficiaryId: optionalUuid,
  departmentId: optionalUuid,
  serviceId: optionalUuid,
  location: optionalText(150, 'Le lieu'),
  /** Équipement durable affecté à un département, un service ou un lieu : agent qui en répond */
  responsibleId: optionalUuid,
};

type TargetInput = { target: Target; beneficiaryId?: string | null; departmentId?: string | null; serviceId?: string | null; location?: string | null };

/** Contrôle de forme, à brancher dans un superRefine. */
export function checkTarget(d: TargetInput, ctx: z.RefinementCtx) {
  const need = (ok: unknown, path: string, message: string) => { if (!ok) ctx.addIssue({ code: 'custom', path: [path], message }); };
  if (d.target === 'AGENT') need(d.beneficiaryId, 'beneficiaryId', 'Choisissez le bénéficiaire');
  if (d.target === 'DEPARTEMENT') need(d.departmentId, 'departmentId', 'Choisissez le département');
  if (d.target === 'SERVICE') need(d.serviceId, 'serviceId', 'Choisissez le service');
  if (d.target === 'LIEU') {
    need(d.location, 'location', 'Indiquez le bureau ou le lieu');
    need(d.departmentId || d.serviceId, 'departmentId', 'Indiquez le département (ou le service) responsable du lieu');
  }
}

export interface ResolvedTarget {
  target: Target;
  beneficiaryId: string | null;
  departmentId: string;
  unitId: string | null;
  serviceId: string | null;
  location: string | null;
  /** Libellé lisible : « KALALA Jean (M001) », « Département X », « Service Y », « Salle 12 (Département X) » */
  label: string;
}

const inactive = (what: string, name: string) => AppError.badRequest(`${what} « ${name} » est désactivé(e)`);

async function serviceChain(id: string) {
  const s = await prisma.service.findUnique({ where: { id }, include: { unit: { include: { department: true } } } });
  if (!s) throw AppError.badRequest('Service introuvable');
  const chain = [s, s.unit, s.unit.department];
  const off = chain.find((o) => o.status !== 'ACTIF');
  if (off) throw inactive('Le rattachement', off.name);
  return s;
}

async function departmentOf(id: string) {
  const d = await prisma.department.findUnique({ where: { id } });
  if (!d) throw AppError.badRequest('Département introuvable');
  if (d.status !== 'ACTIF') throw inactive('Le département', d.name);
  return d;
}

export async function resolveTarget(input: TargetInput): Promise<ResolvedTarget> {
  switch (input.target) {
    case 'AGENT': {
      const b = await prisma.beneficiary.findUnique({
        where: { id: input.beneficiaryId! },
        include: { department: true, unit: true, service: true },
      });
      if (!b) throw AppError.badRequest('Bénéficiaire introuvable');
      if (b.status !== 'ACTIF') throw AppError.badRequest(`Le bénéficiaire ${b.lastName} ${b.firstName} est désactivé`);
      const off = [b.department, b.unit, b.service].find((o) => o.status !== 'ACTIF');
      if (off) throw AppError.badRequest(`Le rattachement du bénéficiaire est désactivé (${off.name}) : mettez sa fiche à jour`);
      return {
        target: 'AGENT', beneficiaryId: b.id, departmentId: b.departmentId, unitId: b.unitId, serviceId: b.serviceId,
        location: null, label: `${b.lastName} ${b.firstName} (${b.matricule})`,
      };
    }
    case 'SERVICE': {
      const s = await serviceChain(input.serviceId!);
      return {
        target: 'SERVICE', beneficiaryId: null, departmentId: s.unit.departmentId, unitId: s.unitId, serviceId: s.id,
        location: null, label: orgName('Service', s.name),
      };
    }
    case 'DEPARTEMENT': {
      const d = await departmentOf(input.departmentId!);
      return { target: 'DEPARTEMENT', beneficiaryId: null, departmentId: d.id, unitId: null, serviceId: null, location: null, label: orgName('Département', d.name) };
    }
    case 'LIEU': {
      const location = input.location!.trim();
      if (input.serviceId) {
        const s = await serviceChain(input.serviceId);
        return {
          target: 'LIEU', beneficiaryId: null, departmentId: s.unit.departmentId, unitId: s.unitId, serviceId: s.id,
          location, label: `${location} (${orgName('Service', s.name)})`,
        };
      }
      const d = await departmentOf(input.departmentId!);
      return { target: 'LIEU', beneficiaryId: null, departmentId: d.id, unitId: null, serviceId: null, location, label: `${location} (${orgName('Département', d.name)})` };
    }
  }
}

type NameRef = { name: string } | null | undefined;
/** Destinataire d'un bon de sortie en clair (agent, lieu, service ou département). */
export function exitDestination(m: {
  beneficiary?: { matricule: string; lastName: string; middleName?: string | null; firstName: string } | null;
  location?: string | null; service?: NameRef; department?: NameRef;
}) {
  if (m.beneficiary) return `${[m.beneficiary.lastName, m.beneficiary.middleName, m.beneficiary.firstName].filter(Boolean).join(' ')} (${m.beneficiary.matricule})`;
  if (m.location) return `${m.location}${m.service ? ` - ${orgName('Service', m.service.name)}` : m.department ? ` - ${orgName('Département', m.department.name)}` : ''}`;
  if (m.service) return orgName('Service', m.service.name);
  return m.department ? orgName('Département', m.department.name) : '';
}

/** Libellé d'une entrée sans fournisseur : restitution d'un équipement affecté. */
export const RETURN_LABEL = "Retour d'équipement affecté";
