// Delete a child or device together with everything scoped to it, so removals and limit
// rollbacks never orphan dependent records. Used by the deletion endpoints and by the
// entitlement enforcement in domain/family/entitlement.
import {
    deleteChild,
    deleteCommandsForChild,
    deleteCommandsForDevice,
    deleteDeactivationCodesForChild,
    deleteDeactivationCodesForDevice,
    deleteDevice,
    deleteDevicesByChild,
    deleteEventsByChild,
    deleteNotificationsByChild,
    deleteTimeRequestsByChild,
    deleteUsageByChild,
    listDeviceIdsByChild
} from "../../data/records"

// Deletes a device and its commands and one-time codes.
export async function deleteDeviceRecords(deviceId: string): Promise<void> {
    await Promise.all([deleteDevice(deviceId), deleteCommandsForDevice(deviceId), deleteDeactivationCodesForDevice(deviceId)])
}

// Deletes a child together with its devices, usage, commands, events, requests and
// notifications. Returns how many devices were removed (for logging).
export async function deleteChildRecords(childId: string): Promise<number> {
    const deviceIds = await listDeviceIdsByChild(childId)
    // Commands and codes reference device ids, so remove them before the device rows.
    await deleteCommandsForChild(childId)
    await deleteDeactivationCodesForChild(childId)
    await Promise.all([deleteDevicesByChild(childId), deleteUsageByChild(childId), deleteEventsByChild(childId), deleteTimeRequestsByChild(childId), deleteNotificationsByChild(childId)])
    await deleteChild(childId)
    return deviceIds.length
}
