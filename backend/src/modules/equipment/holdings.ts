import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/AppError';

type Holder = { beneficiaryId?: string; departmentId?: string; directionId?: string; unitId?: string; serviceId?: string };

/**
 * Procédure de départ : un agent ou une structure ne se désactive pas tant qu'il détient
 * des équipements en service ou des licences attribuées. On les restitue ou on les
 * réaffecte d'abord, pour qu'aucun matériel ne reste au nom d'un absent.
 */
export async function assertNothingHeld(holder: Holder, label: string) {
  const licenseWhere = holder.beneficiaryId ? { beneficiaryId: holder.beneficiaryId }
    : holder.directionId ? { directionId: holder.directionId }
    : holder.serviceId ? { serviceId: holder.serviceId }
    : null;
  const [equipment, licenses] = await Promise.all([
    prisma.equipmentAssignment.count({
      where: holder.beneficiaryId
        ? { status: 'AFFECTE', OR: [{ beneficiaryId: holder.beneficiaryId }, { responsibleId: holder.beneficiaryId }] }
        : { status: 'AFFECTE', ...holder },
    }),
    licenseWhere ? prisma.licenseAssignment.count({ where: { releasedAt: null, ...licenseWhere } }) : Promise.resolve(0),
  ]);
  if (!equipment && !licenses) return;
  const parts = [
    equipment ? `${equipment} équipement(s) en service (à restituer ou réaffecter dans « Équipements affectés »)` : '',
    licenses ? `${licenses} licence(s) attribuée(s) (à libérer dans « Licences d'applications »)` : '',
  ].filter(Boolean);
  throw new AppError(409, `Désactivation impossible : ${label} détient encore ${parts.join(' et ')}`, 'MATERIEL_DETENU', { equipment, licenses });
}
