import type { Workspace } from "@/features/workspace/use-workspace";
import {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
} from "@/components/ui/message-scroller";
import {
  Message,
  MessageContent,
  MessageHeader,
} from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  Attachment,
  AttachmentContent,
  AttachmentTitle,
} from "@/components/ui/attachment";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { Marker, MarkerContent } from "@/components/ui/marker";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export function ThreadView({ ws }: { ws: Workspace }) {
  return (
    <MessageScrollerProvider key={ws.thread?.id} autoScroll>
      <MessageScroller>
        <MessageScrollerViewport>
          <MessageScrollerContent className="mx-auto max-w-3xl p-4 md:p-8">
            {ws.thread?.messages.map((message) => (
              <MessageScrollerItem
                key={message.id}
                messageId={message.id}
                scrollAnchor={message.role === "user"}
              >
                <Message align={message.role === "user" ? "end" : "start"}>
                  <MessageContent>
                    <MessageHeader>
                      {message.role === "user" ? "You" : "✳ Alex"}
                    </MessageHeader>
                    <Bubble
                      variant={message.role === "user" ? "secondary" : "ghost"}
                      align={message.role === "user" ? "end" : "start"}
                    >
                      <BubbleContent>
                        {message.text || "Inspecting project context…"}
                      </BubbleContent>
                    </Bubble>
                    {message.role === "user" ? (
                      message.attachments.map((name, index) => (
                        <Attachment key={index} size="sm">
                          <AttachmentContent>
                            <AttachmentTitle>{name}</AttachmentTitle>
                          </AttachmentContent>
                        </Attachment>
                      ))
                    ) : (
                      <>
                        <Trace>
                          <TraceCollapsible>
                            <TraceCollapsibleTrigger>
                              <TraceLine
                                {...(message.state === "streaming"
                                  ? { status: "running" }
                                  : {})}
                              >
                                <TraceTitle>
                                  {message.state === "streaming"
                                    ? "Exploring context…"
                                    : "Explored context"}
                                </TraceTitle>
                              </TraceLine>
                            </TraceCollapsibleTrigger>
                            <TraceCollapsibleContent>
                              <code className="break-all">
                                {ws.project?.path ??
                                  "Standalone conversation · no repository attached"}
                              </code>
                            </TraceCollapsibleContent>
                          </TraceCollapsible>
                        </Trace>
                        {message.state === "stopped" ? (
                          <Marker>
                            <MarkerContent>Stopped</MarkerContent>
                          </Marker>
                        ) : (
                          message.state === "complete" && (
                            <Card size="sm">
                              <CardHeader>
                                <CardTitle>
                                  {ws.thread?.status === "settled"
                                    ? "Thread settled"
                                    : "Waiting for your review"}
                                </CardTitle>
                                <CardDescription>
                                  {ws.project
                                    ? "Project context attached · ready for your next instruction"
                                    : "No project · attach one whenever you need it"}
                                </CardDescription>
                              </CardHeader>
                              <CardContent>
                                <Badge variant="secondary">
                                  Simulated response · no files were changed
                                </Badge>
                              </CardContent>
                            </Card>
                          )
                        )}
                      </>
                    )}
                  </MessageContent>
                </Message>
              </MessageScrollerItem>
            ))}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}
