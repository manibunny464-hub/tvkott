import AdminUploadStatus from "@/components/admin/admin-upload-status";

export default function AdminLayout({ children }) {
  return <>{children}<AdminUploadStatus /></>;
}
