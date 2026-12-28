package id.amkecapcut.studio;

interface IShizukuFileService {
    String listCapCutDrafts() = 1;
    boolean writeDraftFile(String folderName, String relativePath, String base64Content, boolean backupIfExists) = 2;
    void destroy() = 16777114;
}
