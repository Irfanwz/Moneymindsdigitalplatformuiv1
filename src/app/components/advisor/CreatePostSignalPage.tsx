import { SignalHorizonField } from "../signals/SignalHorizonField";
import { formatSignalHorizon, resolveSignalHorizon } from "../../../../shared/signalHorizon.js";
import { toast } from "sonner";
import { useEffect, useState } from "react";
import { Header } from "@/app/components/Header";
import { Card } from "@/app/components/ui/card";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { Badge } from "@/app/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/app/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs";
import { Switch } from "@/app/components/ui/switch";
import {
  Signal,
  MessageSquare,
  TrendingUp,
  TrendingDown,
  Minus,
  AlertCircle,
  Image as ImageIcon,
  Paperclip,
  Send,
  Eye,
  X,
  Loader2,
} from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/app/contexts/AuthContext";
import { listAdvisorGroups, createAdvisorSignal, uploadFile } from "@/app/lib/api";
import type { AdvisorGroup, Attachment } from "@/app/types/advisor-groups";

export function CreatePostSignalPage() {
  const navigate = useNavigate();
  const { groupId } = useParams();
  const { session, user } = useAuth();
  const [postType, setPostType] = useState<"post" | "signal">("signal");
  const [isPublishing, setIsPublishing] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Groups loaded from API
  const [groups, setGroups] = useState<AdvisorGroup[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);

  // Form state
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [selectedGroup, setSelectedGroup] = useState(groupId ?? "");
  const [signalType, setSignalType] = useState<"buy" | "sell" | "hold" | "alert">("buy");
  const [predictionTicker, setPredictionTicker] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [timeHorizon, setTimeHorizon] = useState("1hours");
  const [confidenceLevel, setConfidenceLevel] = useState("medium");
  const [tags, setTags] = useState<string[]>([]);
  const [currentTag, setCurrentTag] = useState("");
  const [notifyMembers, setNotifyMembers] = useState(true);
  const [conflictDisclosure, setConflictDisclosure] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);

  const userName = user?.fullName ?? "Advisor";

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function load() {
      try {
        const response = await listAdvisorGroups(session?.token ?? "");
        if (active) {
          setGroups(response.groups);
          if (groupId && response.groups.some((g) => g.id === groupId)) {
            setSelectedGroup(groupId);
          }
        }
      } catch {
        // empty
      } finally {
        if (active) setGroupsLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [user?.id, session?.token, groupId]);

  const handleAddTag = () => {
    if (currentTag.trim() && !tags.includes(currentTag.trim())) {
      setTags([...tags, currentTag.trim()]);
      setCurrentTag("");
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((tag) => tag !== tagToRemove));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: "image" | "file") => {
    const files = e.currentTarget.files;
    if (!files || !user) return;

    setUploadingAttachment(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const result = await uploadFile(session?.token ?? "", file);
        setAttachments((prev) => [...prev, { ...result, type }]);
      }
    } catch (err: any) {
      setError(err?.message ?? "Failed to upload file");
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleRemoveAttachment = (filename: string) => {
    setAttachments(attachments.filter((att) => att.filename !== filename));
  };

  const handlePublish = async () => {
    if (!user || !selectedGroup) return;
    setIsPublishing(true);
    setError(null);
    try {
      if (postType === "signal") {
        if (!timeHorizon) throw new Error("Choose a signal duration.");
        resolveSignalHorizon(timeHorizon);
      }
      const response = await createAdvisorSignal(session?.token ?? "", selectedGroup, {
        postType,
        title,
        content,
        signalType: postType === "signal" ? signalType : "",
        targetPrice: postType === "signal" ? targetPrice : "",
        timeHorizon: postType === "signal" ? timeHorizon : "",
        confidenceLevel: postType === "signal" ? confidenceLevel : "",
        predictionTicker: postType === "signal" && predictionTicker.trim() ? predictionTicker.trim().toUpperCase() : undefined,
        tags,
        attachments: attachments.length > 0 ? attachments : undefined,
        notifyMembers,
        conflictDisclosure: conflictDisclosure.trim() || undefined,
      });
      if (response.agentError) toast.warning(`Signal saved, but AI could not start: ${response.agentError}`);
      else toast.success("Signal published. Follow sentiment and prediction processing in Agent Activity.");
      navigate("/advisor/groups");
    } catch (err: any) {
      setError(err?.message ?? "Failed to publish.");
    } finally {
      setIsPublishing(false);
    }
  };

  const getSignalColor = (type: string) => {
    switch (type) {
      case "buy": return "bg-green-100 dark:bg-green-950/50 text-green-700 dark:text-green-300 border-green-200 dark:border-green-800";
      case "sell": return "bg-red-100 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800";
      case "hold": return "bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800";
      case "alert": return "bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800";
      default: return "bg-muted text-muted-foreground";
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Header userRole="advisor" userName={userName} />

      <div className="w-full px-4 py-6 sm:px-8 sm:py-8 xl:px-14">
        <div className="mb-8">
          <h1 className="text-3xl font-semibold mb-2">Create New Content</h1>
          <p className="text-muted-foreground">Share investment signals and insights with your groups</p>
        </div>

        {error && (
          <div className="mb-6 p-4 bg-destructive/10 border border-destructive/30 text-destructive rounded-lg">{error}</div>
        )}

        <Tabs value={postType} onValueChange={(value) => setPostType(value as "post" | "signal")} className="mb-6">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="signal" className="gap-2"><Signal className="h-4 w-4" />Investment Signal</TabsTrigger>
            <TabsTrigger value="post" className="gap-2"><MessageSquare className="h-4 w-4" />General Post</TabsTrigger>
          </TabsList>

          {/* Investment Signal Form */}
          <TabsContent value="signal" className="space-y-6 mt-6">
            <Card className="p-6">
              <div className="flex items-center gap-3 mb-6">
                <Signal className="h-5 w-5 text-accent" />
                <h2 className="text-xl font-semibold">Investment Signal Details</h2>
              </div>

              <div className="space-y-6">
                <div>
                  <Label>Signal Type *</Label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-2">
                    {([
                      { value: "buy", label: "Buy", icon: TrendingUp },
                      { value: "sell", label: "Sell", icon: TrendingDown },
                      { value: "hold", label: "Hold", icon: Minus },
                      { value: "alert", label: "Alert", icon: AlertCircle },
                    ] as const).map((type) => {
                      const Icon = type.icon;
                      return (
                        <button
                          key={type.value}
                          onClick={() => setSignalType(type.value)}
                          className={`p-4 rounded-lg border-2 transition-colors flex flex-col items-center gap-2 ${
                            signalType === type.value ? getSignalColor(type.value) + " border-current" : "border-border hover:bg-muted"
                          }`}
                        >
                          <Icon className="h-6 w-6" />
                          <span className="font-medium text-sm">{type.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <Label htmlFor="signal-title">Signal Title *</Label>
                  <Input id="signal-title" placeholder="e.g., Strong Buy Signal: FinTech Sector Growth" value={title} onChange={(e) => setTitle(e.target.value)} className="mt-2" />
                </div>

                <div>
                  <Label htmlFor="group">Post to Group *</Label>
                  <Select value={selectedGroup} onValueChange={setSelectedGroup}>
                    <SelectTrigger id="group" className="mt-2"><SelectValue placeholder={groupsLoading ? "Loading groups..." : "Select a group"} /></SelectTrigger>
                    <SelectContent>
                      {groups.map((group) => (
                        <SelectItem key={group.id} value={group.id}>{group.name} ({group.memberCount} members)</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label htmlFor="signal-content">Analysis & Reasoning *</Label>
                  <Textarea id="signal-content" placeholder="Provide detailed analysis, data points, and reasoning behind this signal..." value={content} onChange={(e) => setContent(e.target.value)} rows={8} className="mt-2" />
                </div>

                <div className="grid md:grid-cols-4 gap-4">
                  <div>
                    <Label htmlFor="prediction-ticker">Ticker Symbol</Label>
                    <Input
                      id="prediction-ticker"
                      placeholder="e.g., BTC, AAPL"
                      value={predictionTicker}
                      onChange={(e) => setPredictionTicker(e.target.value.toUpperCase())}
                      maxLength={10}
                      className="mt-2 uppercase"
                    />
                  </div>
                  <div>
                    <Label htmlFor="target-price">Target Price/Valuation</Label>
                    <Input id="target-price" placeholder="e.g., $50M - $75M" value={targetPrice} onChange={(e) => setTargetPrice(e.target.value)} className="mt-2" />
                  </div>
                  <div>
                    <SignalHorizonField value={timeHorizon} onChange={setTimeHorizon} />
                  </div>
                  <div>
                    <Label htmlFor="confidence">Confidence Level</Label>
                    <Select value={confidenceLevel} onValueChange={setConfidenceLevel}>
                      <SelectTrigger id="confidence" className="mt-2"><SelectValue placeholder="Select confidence" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="low">Low Confidence</SelectItem>
                        <SelectItem value="medium">Medium Confidence</SelectItem>
                        <SelectItem value="high">High Confidence</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Tags */}
                <div>
                  <Label htmlFor="tags">Tags</Label>
                  <div className="flex gap-2 mt-2">
                    <Input id="tags" placeholder="Add tags (e.g., FinTech, Series-A)" value={currentTag} onChange={(e) => setCurrentTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddTag(); } }} />
                    <Button type="button" onClick={handleAddTag}>Add</Button>
                  </div>
                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-3">
                      {tags.map((tag) => (
                        <Badge key={tag} variant="outline" className="gap-1 cursor-pointer" onClick={() => handleRemoveTag(tag)}>{tag}<X className="h-3 w-3" /></Badge>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <Label>Attachments</Label>
                  <div className="grid md:grid-cols-2 gap-3 mt-2">
                    <Button variant="outline" className="justify-start" onClick={() => document.getElementById("signal-images")?.click()} disabled={uploadingAttachment}>
                      <ImageIcon className="mr-2 h-4 w-4" />
                      {uploadingAttachment ? "Uploading..." : "Add Images"}
                    </Button>
                    <Button variant="outline" className="justify-start" onClick={() => document.getElementById("signal-files")?.click()} disabled={uploadingAttachment}>
                      <Paperclip className="mr-2 h-4 w-4" />
                      {uploadingAttachment ? "Uploading..." : "Attach Files"}
                    </Button>
                    <input id="signal-images" type="file" multiple accept="image/*" className="hidden" onChange={(e) => handleFileUpload(e, "image")} disabled={uploadingAttachment} />
                    <input id="signal-files" type="file" multiple className="hidden" onChange={(e) => handleFileUpload(e, "file")} disabled={uploadingAttachment} />
                  </div>
                  {attachments.length > 0 && (
                    <div className="mt-4 space-y-2">
                      <p className="text-sm font-medium">Attached Files ({attachments.length})</p>
                      <div className="space-y-2">
                        {attachments.map((att) => (
                          <div key={att.filename} className="flex items-center justify-between p-3 bg-muted rounded-lg">
                            <div className="flex items-center gap-2">
                              {att.type === "image" ? <ImageIcon className="h-4 w-4" /> : <Paperclip className="h-4 w-4" />}
                              <span className="text-sm">{att.filename}</span>
                            </div>
                            <button onClick={() => handleRemoveAttachment(att.filename)} className="text-muted-foreground hover:text-foreground">
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          </TabsContent>

          {/* General Post Form */}
          <TabsContent value="post" className="space-y-6 mt-6">
            <Card className="p-6">
              <div className="flex items-center gap-3 mb-6">
                <MessageSquare className="h-5 w-5 text-accent" />
                <h2 className="text-xl font-semibold">Post Details</h2>
              </div>

              <div className="space-y-6">
                <div>
                  <Label htmlFor="post-title">Post Title *</Label>
                  <Input id="post-title" placeholder="e.g., Key Takeaways from Q4 Market Analysis" value={title} onChange={(e) => setTitle(e.target.value)} className="mt-2" />
                </div>
                <div>
                  <Label htmlFor="post-group">Post to Group *</Label>
                  <Select value={selectedGroup} onValueChange={setSelectedGroup}>
                    <SelectTrigger id="post-group" className="mt-2"><SelectValue placeholder={groupsLoading ? "Loading groups..." : "Select a group"} /></SelectTrigger>
                    <SelectContent>
                      {groups.map((group) => (
                        <SelectItem key={group.id} value={group.id}>{group.name} ({group.memberCount} members)</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="post-content">Content *</Label>
                  <Textarea id="post-content" placeholder="Share your insights, advice, or updates..." value={content} onChange={(e) => setContent(e.target.value)} rows={10} className="mt-2" />
                </div>
                <div>
                  <Label htmlFor="post-tags">Tags</Label>
                  <div className="flex gap-2 mt-2">
                    <Input id="post-tags" placeholder="Add tags" value={currentTag} onChange={(e) => setCurrentTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddTag(); } }} />
                    <Button type="button" onClick={handleAddTag}>Add</Button>
                  </div>
                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-3">
                      {tags.map((tag) => (
                        <Badge key={tag} variant="outline" className="gap-1 cursor-pointer" onClick={() => handleRemoveTag(tag)}>{tag}<X className="h-3 w-3" /></Badge>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <Label>Attachments</Label>
                  <div className="grid md:grid-cols-2 gap-3 mt-2">
                    <Button variant="outline" className="justify-start" onClick={() => document.getElementById("post-images")?.click()} disabled={uploadingAttachment}>
                      <ImageIcon className="mr-2 h-4 w-4" />
                      {uploadingAttachment ? "Uploading..." : "Add Images"}
                    </Button>
                    <Button variant="outline" className="justify-start" onClick={() => document.getElementById("post-files")?.click()} disabled={uploadingAttachment}>
                      <Paperclip className="mr-2 h-4 w-4" />
                      {uploadingAttachment ? "Uploading..." : "Attach Files"}
                    </Button>
                    <input id="post-images" type="file" multiple accept="image/*" className="hidden" onChange={(e) => handleFileUpload(e, "image")} disabled={uploadingAttachment} />
                    <input id="post-files" type="file" multiple className="hidden" onChange={(e) => handleFileUpload(e, "file")} disabled={uploadingAttachment} />
                  </div>
                  {attachments.length > 0 && (
                    <div className="mt-4 space-y-2">
                      <p className="text-sm font-medium">Attached Files ({attachments.length})</p>
                      <div className="space-y-2">
                        {attachments.map((att) => (
                          <div key={att.filename} className="flex items-center justify-between p-3 bg-muted rounded-lg">
                            <div className="flex items-center gap-2">
                              {att.type === "image" ? <ImageIcon className="h-4 w-4" /> : <Paperclip className="h-4 w-4" />}
                              <span className="text-sm">{att.filename}</span>
                            </div>
                            <button onClick={() => handleRemoveAttachment(att.filename)} className="text-muted-foreground hover:text-foreground">
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Publishing Options */}
        <Card className="p-6 mb-6">
          <h3 className="font-semibold mb-4">Publishing Options</h3>
          <div className="space-y-4">
            <div className="p-4 border border-border rounded-lg space-y-2">
              <Label htmlFor="conflict-disclosure" className="font-medium">Conflict-of-interest disclosure (optional)</Label>
              <div className="text-sm text-muted-foreground">Do you or your family hold a position in, or have a financial interest in, the security you discuss? Members will see this with the {postType === "signal" ? "signal" : "post"}.</div>
              <Input id="conflict-disclosure" maxLength={500} placeholder="e.g. I hold BTC and may buy more in the next 7 days" value={conflictDisclosure} onChange={(e) => setConflictDisclosure(e.target.value)} />
            </div>
            <div className="flex items-center justify-between p-4 border border-border rounded-lg">
              <div>
                <div className="font-medium">Notify Group Members</div>
                <div className="text-sm text-muted-foreground">Send notification to all group members</div>
              </div>
              <Switch checked={notifyMembers} onCheckedChange={setNotifyMembers} />
            </div>
            {postType === "signal" && (
              <div className="p-4 border border-cyan-500/30 bg-cyan-50/60 dark:bg-cyan-950/20 rounded-xl">
                <div className="flex items-start gap-3">
                  <AlertCircle className="h-5 w-5 text-cyan-600 dark:text-cyan-400 mt-0.5" />
                  <div>
                    <div className="font-semibold text-cyan-800 dark:text-cyan-300 mb-1">Investment Signal Disclaimer</div>
                    <p className="text-sm text-muted-foreground">By publishing this signal, you confirm that this is educational content and not financial advice.</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" className="rounded-none border-slate-200 dark:border-slate-700" onClick={() => navigate("/advisor/groups")} disabled={isPublishing}>
            <X className="mr-2 h-4 w-4" />Cancel
          </Button>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" className="rounded-none border-slate-200 dark:border-slate-700" onClick={() => setShowPreview(true)} disabled={!title.trim()}>
              <Eye className="mr-2 h-4 w-4" />Preview
            </Button>
            <Button className="rounded-none bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white font-semibold shadow-sm" onClick={handlePublish} disabled={isPublishing}>
              {isPublishing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              {isPublishing ? "Publishing..." : `Publish ${postType === "signal" ? "Signal" : "Post"}`}
            </Button>
          </div>
        </div>

        {/* Preview Modal */}
        {showPreview && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setShowPreview(false)}>
            <div className="bg-background rounded-xl shadow-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between p-4 border-b">
                <div className="flex items-center gap-2">
                  <Eye className="h-4 w-4 text-muted-foreground" />
                  <h3 className="font-semibold">Preview</h3>
                </div>
                <button onClick={() => setShowPreview(false)} className="text-muted-foreground hover:text-foreground">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6">
                {/* Post Card Preview */}
                <Card className="p-6">
                  {/* Author Header */}
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-accent/10 flex items-center justify-center">
                        <span className="text-sm font-semibold text-accent">{userName.charAt(0)}</span>
                      </div>
                      <div>
                        <div className="font-medium">{userName}</div>
                        <div className="text-xs text-muted-foreground">
                          {groups.find((g) => g.id === selectedGroup)?.name || "Select a group"} · Just now
                        </div>
                      </div>
                    </div>
                    {postType === "signal" && (
                      <div className={`px-3 py-1 rounded-full text-sm font-medium border ${getSignalColor(signalType)}`}>
                        {signalType.charAt(0).toUpperCase() + signalType.slice(1)}
                      </div>
                    )}
                  </div>

                  {/* Title */}
                  <h2 className="text-lg font-semibold mb-3">{title || "Untitled"}</h2>

                  {/* Signal Details */}
                  {postType === "signal" && (targetPrice || timeHorizon || confidenceLevel) && (
                    <div className="grid grid-cols-3 gap-3 mb-4">
                      {targetPrice && (
                        <div className="p-3 bg-muted/50 rounded-lg text-center">
                          <div className="text-xs text-muted-foreground mb-1">Target Price</div>
                          <div className="text-sm font-semibold">{targetPrice}</div>
                        </div>
                      )}
                      {timeHorizon && (
                        <div className="p-3 bg-muted/50 rounded-lg text-center">
                          <div className="text-xs text-muted-foreground mb-1">Time Horizon</div>
                          <div className="text-sm font-semibold capitalize">{formatSignalHorizon(timeHorizon)}</div>
                        </div>
                      )}
                      {confidenceLevel && (
                        <div className="p-3 bg-muted/50 rounded-lg text-center">
                          <div className="text-xs text-muted-foreground mb-1">Confidence</div>
                          <div className="text-sm font-semibold capitalize">{confidenceLevel}</div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Content */}
                  {content && (
                    <div className="text-sm text-muted-foreground whitespace-pre-wrap mb-4">{content}</div>
                  )}

                  {/* Attachments Preview */}
                  {attachments.length > 0 && (
                    <div className="mb-4">
                      {attachments.filter((a) => a.type === "image").length > 0 && (
                        <div className="grid grid-cols-2 gap-2 mb-2">
                          {attachments.filter((a) => a.type === "image").map((att) => (
                            <div key={att.filename} className="rounded-lg overflow-hidden bg-muted aspect-video flex items-center justify-center">
                              <img src={att.url} alt={att.filename} className="w-full h-full object-cover" />
                            </div>
                          ))}
                        </div>
                      )}
                      {attachments.filter((a) => a.type === "file").map((att) => (
                        <div key={att.filename} className="flex items-center gap-2 p-2 bg-muted/50 rounded-lg text-sm">
                          <Paperclip className="h-4 w-4 text-muted-foreground" />
                          <span>{att.filename}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Tags */}
                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-4">
                      {tags.map((tag) => (
                        <Badge key={tag} variant="outline" className="text-xs">{tag}</Badge>
                      ))}
                    </div>
                  )}

                  {/* Footer */}
                  <div className="flex items-center gap-4 pt-4 border-t text-muted-foreground text-xs">
                    <span>0 reactions</span>
                    <span>0 comments</span>
                    {notifyMembers && <span className="ml-auto">Members will be notified</span>}
                  </div>
                </Card>
              </div>

              {/* Preview Actions */}
              <div className="flex items-center justify-end gap-3 p-4 border-t">
                <Button variant="outline" onClick={() => setShowPreview(false)}>
                  Edit
                </Button>
                <Button onClick={() => { setShowPreview(false); handlePublish(); }} disabled={isPublishing}>
                  <Send className="mr-2 h-4 w-4" />
                  Publish {postType === "signal" ? "Signal" : "Post"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
