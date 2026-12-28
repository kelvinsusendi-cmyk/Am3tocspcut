package id.amkecapcut.studio;

interface IShizukuFileService {
    String listCapCutDrafts();
    boolean writeDraftFile(String folderName, String relativePath, String base64Content, boolean backupIfExists);
    void destroy() = 16777114;
}
