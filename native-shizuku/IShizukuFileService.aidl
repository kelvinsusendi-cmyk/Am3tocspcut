package id.amkecapcut.studio;

interface IShizukuFileService {
    String listCapCutDrafts() = 1;
    boolean writeDraftFile(String targetPathOrFolder, String relativePath, String base64Content, boolean backupIfExists) = 2;
    String diagnosePaths() = 3;
    void destroy() = 16777114;
}
