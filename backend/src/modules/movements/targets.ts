import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/AppError';
import { optionalText, optionalUuid } from '../../utils/schemas';

/**
 * Destinataire d'une sortie ou d'une affectation : un agent, une direction, un service
 * ou un lieu (bureau, salle, site). Le rattachement est toujours relu en base (jamais
 * repris du client) et aboutit à une direction : le « fait » du plan d'affectation en dépend.
 */
/**
 * Nom d'une structure précédé de son niveau, sans doublon : « Service Paie », mais
 * « Service Réseaux et Télécoms » reste tel quel s'il commence déjà par « Service ».
 */
export function orgName(kind: 'Service' | 'Direction', name: string) {
  return name.toLowerCase().startsWith(kind.toLowerCase()) ? name : `${kind} ${name}`;
}

export const TARGETS = ['AGENT', 'DIRECTION', 'SERVICE', 'LIEU'] as const;
export type Target = (typeof TARGETS)[number];

export const targetFields = {
  target: z.enum(TARGETS, { message: 'Destinataire invalide' }).default('AGENT'),
  beneficiaryId: optionalUuid,
  directionId: optionalUuid,
  serviceId: optionalUuid,
  location: optionalText(150, 'Le lieu'),
  /** Équipement durable affecté à une direction, un service ou un lieu : agent qui en répond */
  responsibleId: optionalUuid,
};

type TargetInput = { target: Target; beneficiaryId?: string | null; directionId?: string | null; serviceId?: string | null; location?: string | null };

/** Contrôle de forme, à brancher dans un superRefine. */
export function checkTarget(d: TargetInput, ctx: z.RefinementCtx) {
  const need = (ok: unknown, path: string, message: string) => { if (!ok) ctx.addIssue({ code: 'custom', path: [path], message }); };
  if (d.target === 'AGENT') need(d.beneficiaryId, 'beneficiaryId', 'Choisissez le bénéficiaire');
  if (d.target === 'DIRECTION') need(d.directionId, 'directionId', 'Choisissez la direction');
  if (d.target === 'SERVICE') need(d.serviceId, 'serviceId', 'Choisissez le service');
  if (d.target === 'LIEU') {
    need(d.location, 'location', 'Indiquez le bureau ou le lieu');
    need(d.directionId || d.serviceId, 'directionId', 'Indiquez la direction (ou le service) responsable du lieu');
  }
}

export interface ResolvedTarget {
  target: Target;
  beneficiaryId: string | null;
  departmentId: string;
  directionId: string;
  unitId: string | null;
  serviceId: string | null;
  location: string | null;
  /** Libellé lisible : « KALALA Jean (M001) », « Direction X », « Service Y », « Salle 12 (Direction X) » */
  label: string;
}

const inactive = (what: string, name: string) => AppError.badRequest(`${what} « ${name} » est désactivé(e)`);

async function serviceChain(id: string) {
  const s = await prisma.service.findUnique({ where: { id }, include: { unit: { include: { direction: { include: { department: true } } } } } });
  if (!s) throw AppError.badRequest('Service introuvable');
  const chain = [s, s.unit, s.unit.direction, s.unit.direction.department];
  const off = chain.find((o) => o.status !== 'ACTIF');
  if (off) throw inactive('Le rattachement', off.name);
  return s;
}

async function directionChain(id: string) {
  const d = await prisma.direction.findUnique({ where: { id }, include: { department: true } });
  if (!d) throw AppError.badRequest('Direction introuvable');
  const off = [d, d.department].find((o) => o.status !== 'ACTIF');
  if (off) throw inactive('Le rattachement', off.name);
  return d;
}

export async function resolveTarget(input: TargetInput): Promise<ResolvedTarget> {
  switch (input.target) {
    case 'AGENT': {
      const b = await prisma.beneficiary.findUnique({
        where: { id: input.beneficiaryId! },
        include: { department: true, direction: true, unit: true, service: true },
      });
      if (!b) throw AppError.badRequest('Bénéficiaire introuvable');
      if (b.status !== 'ACTIF') throw AppError.badRequest(`Le bénéficiaire ${b.lastName} ${b.firstName} est désactivé`);
      const off = [b.department, b.direction, b.unit, b.service].find((o) => o.status !== 'ACTIF');
      if (off) throw AppError.badRequest(`Le rattachement du bénéficiaire est désactivé (${off.name}) : mettez sa fiche à jour`);
      return {
        target: 'AGENT', beneficiaryId: b.id, departmentId: b.departmentId, directionId: b.directionId, unitId: b.unitId, serviceId: b.serviceId,
        location: null, label: `${b.lastName} ${b.firstName} (${b.matricule})`,
      };
    }
    case 'SERVICE': {
      const s = await serviceChain(input.serviceId!);
      return {
        target: 'SERVICE', beneficiaryId: null, departmentId: s.unit.direction.departmentId, directionId: s.unit.directionId, unitId: s.unitId, serviceId: s.id,
        location: null, label: orgName('Service', s.name),
      };
    }
    case 'DIRECTION': {
      const d = await directionChain(input.directionId!);
      return { target: 'DIRECTION', beneficiaryId: null, departmentId: d.departmentId, directionId: d.id, unitId: null, serviceId: null, location: null, label: orgName('Direction', d.name) };
    }
    case 'LIEU': {
      const location = input.location!.trim();
      if (input.serviceId) {
        const s = await serviceChain(input.serviceId);
        return {
          target: 'LIEU', beneficiaryId: null, departmentId: s.unit.direction.departmentId, directionId: s.unit.directionId, unitId: s.unitId, serviceId: s.id,
          location, label: `${location} (${orgName('Service', s.name)})`,
        };
      }
      const d = await directionChain(input.directionId!);
      return { target: 'LIEU', beneficiaryId: null, departmentId: d.departmentId, directionId: d.id, unitId: null, serviceId: null, location, label: `${location} (${orgName('Direction', d.name)})` };
    }
  }
}

type NameRef = { name: string } | null | undefined;
/** Destinataire d'un bon de sortie en clair (agent, lieu, service ou direction). */
export function exitDestination(m: {
  beneficiary?: { matricule: string; lastName: string; middleName?: string | null; firstName: string } | null;
  location?: string | null; service?: NameRef; direction?: NameRef;
}) {
  if (m.beneficiary) return `${[m.beneficiary.lastName, m.beneficiary.middleName, m.beneficiary.firstName].filter(Boolean).join(' ')} (${m.beneficiary.matricule})`;
  if (m.location) return `${m.location}${m.service ? ` - ${orgName('Service', m.service.name)}` : m.direction ? ` - ${orgName('Direction', m.direction.name)}` : ''}`;
  if (m.service) return orgName('Service', m.service.name);
  return m.direction ? orgName('Direction', m.direction.name) : '';
}

/** Libellé d'une entrée sans fournisseur : restitution d'un équipement affecté. */
export const RETURN_LABEL = "Retour d'équipement affecté";
